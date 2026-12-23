import fs from "node:fs";
import path from "node:path";
import {
  JobJsonSchema,
  type JobJson,
  type JobState,
  type ParsedProjectBundle,
  type WordsJson,
} from "@meocam/schema";
import { loadChannels, loadSkills, parseVideoMarkdown } from "@meocam/parser";
import { alignLineWords, buildTimeline, type PerLineAudioData } from "@meocam/timeline";
import { readJsonIfExists, writeFileAtomic, writeJsonAtomic } from "./atomic-fs.ts";
import {
  concatVoiceSegments,
  mixAndNormalizeAudio,
  prepareLineWav,
  type AudioProbeInfo,
  type SfxMixTrack,
} from "./audio-mix.ts";
import type { AlignProvider, TtsProvider } from "./providers.ts";
import {
  computeAlignCacheKey,
  computeTtsCacheKey,
  findValidCachedTake,
  getNextTakeNumber,
  hashFileSha256,
  loadTtsCacheManifest,
  saveTtsCacheManifest,
  type LineTakeRecord,
} from "./tts-cache.ts";
import { validateLineWavQuality } from "./wav-utils.ts";
import { FasterWhisperAlignProvider, VieNeuTtsProvider } from "./worker-client.ts";
import { PipelineCancelledError } from "./job-manager.ts";

export interface RunAudioPipelineOptions {
  workspaceRoot: string;
  sourceMarkdownPath: string;
  projectDir?: string | undefined;
  voiceOverride?: string | undefined;
  refAudioOverride?: string | undefined;
  regenerateLines?: readonly string[] | undefined;
  pauseSec?: number | undefined;
  matchThreshold?: number | undefined;
  musicPath?: string | undefined;
  ttsProvider?: TtsProvider | undefined;
  alignProvider?: AlignProvider | undefined;
  signal?: AbortSignal | undefined;
  onLog?: ((message: string) => void) | undefined;
}

export interface RunAudioPipelineResult {
  projectDir: string;
  slug: string;
  synthesizedLines: string[];
  cachedLines: string[];
  alignedLines: string[];
  cachedAlignments: string[];
  lowConfidenceLines: string[];
  voWavPath: string;
  mixWavPath: string;
  wordsJsonPath: string;
  voProbe: AudioProbeInfo;
  mixProbe: AudioProbeInfo;
  wordsJson: WordsJson;
}

export function materializeProjectFiles(
  projectDir: string,
  sourceMarkdown: string,
  bundle: ParsedProjectBundle,
): void {
  fs.mkdirSync(projectDir, { recursive: true });
  writeFileAtomic(path.join(projectDir, "source.md"), sourceMarkdown);
  writeJsonAtomic(path.join(projectDir, "project.json"), bundle.project);
  writeJsonAtomic(path.join(projectDir, "script.json"), bundle.script);
  writeJsonAtomic(path.join(projectDir, "say.json"), bundle.say);
  writeJsonAtomic(path.join(projectDir, "shots.json"), bundle.shots);
}

export function updateJobState(
  projectDir: string,
  state: JobState,
  error: { step: string; message: string; hint: string } | null = null,
): JobJson {
  const jobPath = path.join(projectDir, "job.json");
  const prev = readJsonIfExists<Partial<JobJson>>(jobPath);
  const nextVersion = typeof prev?.version === "number" ? prev.version + 1 : 1;
  const job = JobJsonSchema.parse({
    state,
    version: nextVersion,
    updatedAt: new Date().toISOString(),
    error,
  });
  writeJsonAtomic(jobPath, job);
  return job;
}

/**
 * Full M2 Audio, Alignment, Timeline & Mix pipeline:
 * 1. Parse and validate video.md, materialize project JSONs.
 * 2. Synthesize each dialogue line with SHA-256 caching, quality checks, and up to 2 retries.
 * 3. Prepare 48 kHz trimmed line WAVs and run cached faster-whisper alignment + Needleman-Wunsch mapping.
 * 4. Build synchronized words.json timeline + audioSegments.
 * 5. Concatenate vo.wav (48 kHz) and mix/normalize mix.wav (48 kHz, ~ -14 LUFS, TP < -1 dB).
 */
export async function runAudioPipeline(
  opts: RunAudioPipelineOptions,
): Promise<RunAudioPipelineResult> {
  const log = opts.onLog ?? (() => undefined);
  const pauseSec = opts.pauseSec ?? 0.3;
  const matchThreshold = opts.matchThreshold ?? 0.65;
  const regenerateSet = new Set(opts.regenerateLines ?? []);

  const rawMarkdown = fs.readFileSync(opts.sourceMarkdownPath, "utf8");
  const skills = loadSkills(path.join(opts.workspaceRoot, "skills"));
  const channels = loadChannels(path.join(opts.workspaceRoot, "channels"));
  const parsed = parseVideoMarkdown(rawMarkdown, { skills, channels });

  if (!parsed.ok || !parsed.bundle) {
    const details = parsed.errors
      .map((e) => `Line ${e.line} [${e.code}]: ${e.message}`)
      .join("\n");
    throw new Error(`Invalid video.md (${parsed.errors.length} error(s)):\n${details}`);
  }

  const bundle = parsed.bundle;
  const projectDir =
    opts.projectDir ?? path.join(opts.workspaceRoot, "projects", bundle.project.slug);
  const audioDir = path.join(projectDir, "audio");
  const linesDir = path.join(audioDir, "lines");
  const manifestPath = path.join(audioDir, "tts-cache.json");

  fs.mkdirSync(linesDir, { recursive: true });
  materializeProjectFiles(projectDir, rawMarkdown, bundle);
  updateJobState(projectDir, "parsed");

  const manifest = loadTtsCacheManifest(manifestPath);
  const ownsTts = !opts.ttsProvider;
  const ownsAlign = !opts.alignProvider;
  const ttsProvider =
    opts.ttsProvider ?? new VieNeuTtsProvider({ workspaceRoot: opts.workspaceRoot });
  const alignProvider =
    opts.alignProvider ?? new FasterWhisperAlignProvider({ workspaceRoot: opts.workspaceRoot });

  const synthesizedLines: string[] = [];
  const cachedLines: string[] = [];
  const alignedLines: string[] = [];
  const cachedAlignments: string[] = [];
  const lowConfidenceLines: string[] = [];

  let currentStep = "voicing";

  try {
    const assertNotCancelled = () => {
      if (opts.signal?.aborted) {
        throw new PipelineCancelledError();
      }
    };

    assertNotCancelled();
    // --- Step 1: Per-line TTS with cache, regenerate takes, and quality retries ---
    updateJobState(projectDir, "voicing");
    const activeLineRecords = new Map<string, LineTakeRecord>();

    for (const line of bundle.script.lines) {
      assertNotCancelled();
      const spokenText = bundle.say.spokenLines[line.id] ?? line.text;
      const baseVoice =
        opts.voiceOverride ??
        bundle.project.voices[line.speaker] ??
        bundle.project.voices.default ??
        "PLACEHOLDER_OWNER_LOCAL_VOICE";
      const refAudio = opts.refAudioOverride;
      const settings = { denoise: true };

      const existingEntry = manifest.lines[line.id];
      const forceRegenerate = regenerateSet.has(line.id);

      let chosenRecord: LineTakeRecord | null = null;
      if (!forceRegenerate) {
        const takeToCheck = existingEntry?.activeTake ?? 1;
        const expectedKey = computeTtsCacheKey({
          spokenText,
          voice: baseVoice,
          refAudio,
          modelVersion: ttsProvider.modelVersion,
          settings,
          take: takeToCheck,
        });
        chosenRecord = findValidCachedTake(manifest, audioDir, line.id, expectedKey);

        // Also check take=1 if activeTake > 1 (e.g., text reverted back to an earlier take)
        if (!chosenRecord && takeToCheck !== 1) {
          const take1Key = computeTtsCacheKey({
            spokenText,
            voice: baseVoice,
            refAudio,
            modelVersion: ttsProvider.modelVersion,
            settings,
            take: 1,
          });
          chosenRecord = findValidCachedTake(manifest, audioDir, line.id, take1Key);
        }
      }

      if (chosenRecord) {
        cachedLines.push(line.id);
        activeLineRecords.set(line.id, chosenRecord);
        log(`[tts] ${line.id}: cache hit (take ${chosenRecord.take}, ${chosenRecord.durationSec}s)`);
        continue;
      }

      // Synthesize with up to 2 retries on new take if quality check fails (Section 10.1)
      let successRecord: LineTakeRecord | null = null;
      let lastFailureReason = "Unknown synthesis error";
      const maxAttempts = 3; // initial + 2 retries

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const take = getNextTakeNumber(manifest, line.id);
        const cacheKey = computeTtsCacheKey({
          spokenText,
          voice: baseVoice,
          refAudio,
          modelVersion: ttsProvider.modelVersion,
          settings,
          take,
        });
        const shortHash = cacheKey.slice(0, 8);
        const rawRel = path.posix.join("lines", `${line.id}-t${take}-${shortHash}.raw.wav`);
        const prepRel = path.posix.join("lines", `${line.id}-t${take}-${shortHash}.wav`);
        const rawAbs = path.join(audioDir, rawRel);
        const prepAbs = path.join(audioDir, prepRel);

        log(`[tts] ${line.id}: synthesizing take ${take} (attempt ${attempt}/${maxAttempts})...`);
        const synth = await ttsProvider.synthesizeLine({
          text: spokenText,
          outputPath: rawAbs,
          voice: baseVoice,
          refAudio,
          denoise: true,
          take,
        });

        const quality = validateLineWavQuality(rawAbs, spokenText, synth.metrics);
        if (!quality.ok || !quality.metrics) {
          lastFailureReason = quality.reason ?? "Audio quality check failed";
          log(`[tts] ${line.id}: take ${take} rejected (${lastFailureReason})`);
          // Record the take number in manifest so retries increment take cleanly while keeping old files on disk
          if (!manifest.lines[line.id]) {
            manifest.lines[line.id] = { lineId: line.id, activeTake: take, takes: [] };
          }
          manifest.lines[line.id]!.takes.push({
            take,
            cacheKey: `failed-${cacheKey}`,
            rawWavFile: rawRel,
            preparedWavFile: prepRel,
            preparedWavSha256: "",
            voice: synth.voice,
            spokenText,
            durationSec: synth.metrics?.durationSec ?? 0,
            metrics: synth.metrics,
            createdAt: new Date().toISOString(),
          });
          continue;
        }

        const prepared = prepareLineWav(rawAbs, prepAbs);
        const prepSha = hashFileSha256(prepAbs);

        successRecord = {
          take,
          cacheKey,
          rawWavFile: rawRel,
          preparedWavFile: prepRel,
          preparedWavSha256: prepSha,
          voice: synth.voice,
          spokenText,
          durationSec: prepared.probe.durationSec,
          metrics: quality.metrics,
          createdAt: new Date().toISOString(),
        };

        if (!manifest.lines[line.id]) {
          manifest.lines[line.id] = { lineId: line.id, activeTake: take, takes: [] };
        }
        manifest.lines[line.id]!.activeTake = take;
        manifest.lines[line.id]!.takes.push(successRecord);
        saveTtsCacheManifest(manifestPath, manifest);
        break;
      }

      if (!successRecord) {
        throw new Error(
          `TTS quality check failed for line '${line.id}' after ${maxAttempts} attempts: ${lastFailureReason}`,
        );
      }

      synthesizedLines.push(line.id);
      activeLineRecords.set(line.id, successRecord);
      log(`[tts] ${line.id}: ready (take ${successRecord.take}, ${successRecord.durationSec}s)`);
    }

    saveTtsCacheManifest(manifestPath, manifest);

    // --- Step 2: Per-line ASR alignment with cache & Needleman-Wunsch mapping ---
    assertNotCancelled();
    currentStep = "aligning";
    updateJobState(projectDir, "aligning");
    const lineAudioMap = new Map<string, PerLineAudioData>();

    for (const line of bundle.script.lines) {
      assertNotCancelled();
      const record = activeLineRecords.get(line.id);
      if (!record) {
        throw new Error(`Internal error: missing active TTS take for line '${line.id}'`);
      }

      const prepAbs = path.join(audioDir, record.preparedWavFile);
      const lineOverrides = bundle.say.overrides.filter((o) => o.line === line.id);
      const alignKey = computeAlignCacheKey({
        wavSha256: record.preparedWavSha256,
        spokenText: record.spokenText,
        displayText: line.text,
        language: "vi",
        modelVersion: alignProvider.modelVersion,
      });

      const cachedAlign = manifest.alignments[alignKey];
      if (cachedAlign) {
        cachedAlignments.push(line.id);
        if (cachedAlign.lowConfidence) {
          lowConfidenceLines.push(line.id);
        }
        lineAudioMap.set(line.id, {
          lineId: line.id,
          wavFile: record.preparedWavFile,
          wavAbsolutePath: prepAbs,
          durationSec: record.durationSec,
          matchRatio: cachedAlign.matchRatio,
          lowConfidence: cachedAlign.lowConfidence,
          localWords: cachedAlign.localWords,
        });
        log(`[align] ${line.id}: cache hit (matchRatio=${cachedAlign.matchRatio})`);
        continue;
      }

      log(`[align] ${line.id}: transcribing and aligning...`);
      const asrRes = await alignProvider.transcribeLine({
        audioPath: prepAbs,
        language: "vi",
        expectedSpokenText: record.spokenText,
      });

      const aligned = alignLineWords({
        displayText: line.text,
        lineOverrides,
        asrWords: asrRes.words,
        durationSec: record.durationSec,
        matchThreshold,
      });

      manifest.alignments[alignKey] = {
        cacheKey: alignKey,
        wavSha256: record.preparedWavSha256,
        matchRatio: aligned.matchRatio,
        lowConfidence: aligned.lowConfidence,
        localWords: aligned.words,
        createdAt: new Date().toISOString(),
      };
      saveTtsCacheManifest(manifestPath, manifest);

      alignedLines.push(line.id);
      if (aligned.lowConfidence) {
        lowConfidenceLines.push(line.id);
      }

      lineAudioMap.set(line.id, {
        lineId: line.id,
        wavFile: record.preparedWavFile,
        wavAbsolutePath: prepAbs,
        durationSec: record.durationSec,
        matchRatio: aligned.matchRatio,
        lowConfidence: aligned.lowConfidence,
        localWords: aligned.words,
      });
      log(
        `[align] ${line.id}: done (matchRatio=${aligned.matchRatio}${aligned.lowConfidence ? " LOW_CONFIDENCE" : ""})`,
      );
    }

    // --- Step 3: Build global timeline (words.json) ---
    assertNotCancelled();
    currentStep = "timeline";
    const built = buildTimeline({
      bundle,
      lineAudio: lineAudioMap,
      pauseSec,
    });
    const wordsJsonPath = path.join(audioDir, "words.json");
    writeJsonAtomic(wordsJsonPath, built.wordsJson);

    // --- Step 4: Concat vo.wav and mix/normalize mix.wav ---
    assertNotCancelled();
    currentStep = "audio_mix";
    const voWavPath = path.join(audioDir, "vo.wav");
    const mixWavPath = path.join(audioDir, "mix.wav");

    log(`[mix] concatenating ${built.audioSegments.length} audio segments into vo.wav...`);
    const voProbe = concatVoiceSegments(built.audioSegments, voWavPath);

    // Collect optional SFX tracks from skills/<skillId>/sfx/<id>.wav if present
    const sfxDir = path.join(opts.workspaceRoot, "skills", bundle.project.skillId, "sfx");
    const sfxTracks: SfxMixTrack[] = [];
    for (const shot of built.wordsJson.shots) {
      for (const ev of shot.events) {
        if (ev.type === "sfx") {
          const candidate = path.join(sfxDir, `${ev.id}.wav`);
          if (fs.existsSync(candidate)) {
            sfxTracks.push({ path: candidate, timeSec: ev.timeSec, gainDb: -6 });
          }
        }
      }
    }

    log(`[mix] mixing and normalizing (-14 LUFS, TP < -1 dB) into mix.wav...`);
    const mixProbe = mixAndNormalizeAudio({
      voWavPath,
      outMixWavPath: mixWavPath,
      totalDurationSec: voProbe.durationSec,
      sfxTracks,
      musicPath: opts.musicPath,
    });

    updateJobState(projectDir, "review_stills");

    return {
      projectDir,
      slug: bundle.project.slug,
      synthesizedLines,
      cachedLines,
      alignedLines,
      cachedAlignments,
      lowConfidenceLines,
      voWavPath,
      mixWavPath,
      wordsJsonPath,
      voProbe,
      mixProbe,
      wordsJson: built.wordsJson,
    };
  } catch (err) {
    if (err instanceof PipelineCancelledError) {
      updateJobState(projectDir, "cancelled", null);
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    updateJobState(projectDir, "failed", {
      step: currentStep,
      message,
      hint: "Check worker logs, voice path, or run 'pnpm studio:doctor' to verify tools.",
    });
    throw err;
  } finally {
    if (ownsTts) {
      await ttsProvider.dispose().catch(() => undefined);
    }
    if (ownsAlign) {
      await alignProvider.dispose().catch(() => undefined);
    }
  }
}
