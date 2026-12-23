import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { WordsJsonSchema } from "@meocam/schema";
import {
  FakeAlignProvider,
  FakeTtsProvider,
  JsonLineWorkerProcess,
  computeTtsCacheKey,
  generateSyntheticWavBuffer,
  mixAndNormalizeAudio,
  probeAudioFile,
  readJsonIfExists,
  runAudioPipeline,
  validateLineWavQuality,
  writeFileAtomic,
  writeJsonAtomic,
} from "../src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..", "..", "..");
const exampleMdPath = path.join(
  workspaceRoot,
  "skills",
  "cartoon-3d",
  "examples",
  "meo-di-hoc-muon.md",
);

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("atomic-fs, wav-utils & tts-cache", () => {
  it("writes files atomically and computes deterministic TTS cache keys", () => {
    const dir = createTempDir("meocam-fs-");
    const target = path.join(dir, "nested", "state.json");
    writeJsonAtomic(target, { ok: true, count: 42 });

    const loaded = readJsonIfExists<{ ok: boolean; count: number }>(target);
    expect(loaded).toEqual({ ok: true, count: 42 });

    const k1 = computeTtsCacheKey({
      spokenText: "Xin chào Méo Cam",
      voice: "preset-a",
      modelVersion: "vieneu-3.7.1-v3turbo",
      settings: { denoise: true, speed: 1.0 },
      take: 1,
    });
    const k2 = computeTtsCacheKey({
      spokenText: "Xin chào Méo Cam",
      voice: "preset-a",
      modelVersion: "vieneu-3.7.1-v3turbo",
      settings: { speed: 1.0, denoise: true }, // different key order
      take: 1,
    });
    const k3 = computeTtsCacheKey({
      spokenText: "Xin chào Méo Cam",
      voice: "preset-a",
      modelVersion: "vieneu-3.7.1-v3turbo",
      settings: { denoise: true, speed: 1.0 },
      take: 2,
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("validates WAV quality: accepts healthy speech WAV, rejects silent/clipped/truncated WAVs", () => {
    const dir = createTempDir("meocam-wav-");

    const goodPath = path.join(dir, "good.wav");
    writeFileAtomic(goodPath, generateSyntheticWavBuffer({ durationSec: 1.8, amplitude: 0.25 }));
    expect(validateLineWavQuality(goodPath, "Xin chào các bạn nha").ok).toBe(true);

    const silentPath = path.join(dir, "silent.wav");
    writeFileAtomic(silentPath, generateSyntheticWavBuffer({ durationSec: 1.8, amplitude: 0 }));
    const silentRes = validateLineWavQuality(silentPath, "Xin chào các bạn nha");
    expect(silentRes.ok).toBe(false);
    expect(silentRes.reason).toContain("silent");

    const clippedPath = path.join(dir, "clipped.wav");
    writeFileAtomic(clippedPath, generateSyntheticWavBuffer({ durationSec: 1.8, amplitude: 5.0 }));
    const clippedRes = validateLineWavQuality(clippedPath, "Xin chào các bạn nha");
    expect(clippedRes.ok).toBe(false);
    expect(clippedRes.reason).toContain("clipped");

    const shortPath = path.join(dir, "short.wav");
    writeFileAtomic(shortPath, generateSyntheticWavBuffer({ durationSec: 0.1, amplitude: 0.25 }));
    const shortRes = validateLineWavQuality(
      shortPath,
      "Một hai ba bốn năm sáu bảy tám chín mười",
    );
    expect(shortRes.ok).toBe(false);
    expect(shortRes.reason).toContain("short");
  });
});

describe("JsonLineWorkerProcess restart-once recovery (Section 10.1)", () => {
  it("restarts a dead worker once and succeeds on retry, then fails if it dies a second time", async () => {
    const dir = createTempDir("meocam-worker-");
    const markerPath = path.join(dir, "runs.txt");
    const scriptPath = path.join(dir, "flaky-worker.mjs");

    // Run 1 crashes on "crash_once"; Run 2 succeeds on "crash_once" and crashes on "crash_again"; Run 3 never starts
    fs.writeFileSync(
      scriptPath,
      `
import fs from "node:fs";
import readline from "node:readline";
const marker = ${JSON.stringify(markerPath)};
const prev = fs.existsSync(marker) ? Number(fs.readFileSync(marker, "utf8")) : 0;
const runNum = prev + 1;
fs.writeFileSync(marker, String(runNum));
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const req = JSON.parse(line);
  if (req.cmd === "crash_once" && runNum === 1) {
    process.stderr.write("simulated first crash\\n");
    process.exit(2);
  }
  if (req.cmd === "crash_again") {
    process.stderr.write("simulated second crash\\n");
    process.exit(3);
  }
  if (req.cmd === "shutdown") {
    process.stdout.write(JSON.stringify({ id: req.id, ok: true, result: { shutdown: true } }) + "\\n");
    process.exit(0);
  }
  process.stdout.write(JSON.stringify({ id: req.id, ok: true, result: { runNum } }) + "\\n");
});
`,
      "utf8",
    );

    const worker = new JsonLineWorkerProcess({
      name: "flaky-test-worker",
      command: process.execPath,
      args: [scriptPath],
      cwd: dir,
      defaultTimeoutMs: 5_000,
    });

    try {
      const recovered = await worker.request({ cmd: "crash_once" });
      expect(recovered.runNum).toBe(2);
      expect(worker.getRestartCount()).toBe(1);

      await expect(worker.request({ cmd: "crash_again" })).rejects.toThrow(
        /terminated unexpectedly/,
      );
      expect(worker.getRestartCount()).toBe(1);
    } finally {
      await worker.dispose();
    }
  });
});

describe("M2 end-to-end audio pipeline (fake TTS/Align + real FFmpeg)", () => {
  it("produces vo.wav, mix.wav, words.json and re-synthesizes ONLY an edited line on re-run", async () => {
    const dir = createTempDir("meocam-m2-e2e-");
    const projectDir = path.join(dir, "project with spaces");
    const mdCopy = path.join(dir, "video.md");
    const originalMd = fs.readFileSync(exampleMdPath, "utf8");
    fs.writeFileSync(mdCopy, originalMd, "utf8");

    const fakeTts = new FakeTtsProvider();
    const fakeAlign = new FakeAlignProvider();

    // --- Run 1: fresh synthesis of all 5 lines ---
    const run1 = await runAudioPipeline({
      workspaceRoot,
      sourceMarkdownPath: mdCopy,
      projectDir,
      ttsProvider: fakeTts,
      alignProvider: fakeAlign,
    });

    expect(run1.synthesizedLines).toEqual(["l1", "l2", "l3", "l4", "l5"]);
    expect(run1.cachedLines).toEqual([]);
    expect(run1.alignedLines).toEqual(["l1", "l2", "l3", "l4", "l5"]);
    expect(run1.lowConfidenceLines).toEqual([]);
    expect(fakeTts.calls).toHaveLength(5);
    expect(fakeAlign.calls).toHaveLength(5);

    // Check materialized project artifacts & audio outputs
    expect(fs.existsSync(path.join(projectDir, "project.json"))).toBe(true);
    expect(fs.existsSync(path.join(projectDir, "script.json"))).toBe(true);
    expect(fs.existsSync(path.join(projectDir, "say.json"))).toBe(true);
    expect(fs.existsSync(path.join(projectDir, "shots.json"))).toBe(true);
    expect(fs.existsSync(run1.voWavPath)).toBe(true);
    expect(fs.existsSync(run1.mixWavPath)).toBe(true);
    expect(fs.existsSync(run1.wordsJsonPath)).toBe(true);

    // Verify 48 kHz via ffprobe
    expect(run1.voProbe.sampleRate).toBe(48000);
    expect(run1.voProbe.durationSec).toBeGreaterThan(5);
    expect(run1.mixProbe.sampleRate).toBe(48000);
    expect(run1.mixProbe.channels).toBe(2);

    // Verify words.json preserves script display tokens ("2026", "Méo Cam") while spoken text used overrides
    const wordsJson = WordsJsonSchema.parse(
      JSON.parse(fs.readFileSync(run1.wordsJsonPath, "utf8")),
    );
    expect(wordsJson.words.some((w) => w.text === "2026")).toBe(true);
    const l2Line = wordsJson.lines.find((l) => l.lineId === "l2")!;
    expect(l2Line.spokenText).toContain("hai nghìn không trăm hai mươi sáu");
    expect(l2Line.text).toContain("2026");

    // --- Run 2: edit ONLY line 2 in video.md and re-run ---
    const editedMd = originalMd.replace("bảy giờ rưỡi", "tám giờ rưỡi");
    expect(editedMd).not.toBe(originalMd);
    fs.writeFileSync(mdCopy, editedMd, "utf8");

    const run2 = await runAudioPipeline({
      workspaceRoot,
      sourceMarkdownPath: mdCopy,
      projectDir,
      ttsProvider: fakeTts,
      alignProvider: fakeAlign,
    });

    expect(run2.synthesizedLines).toEqual(["l2"]);
    expect(run2.cachedLines).toEqual(["l1", "l3", "l4", "l5"]);
    expect(run2.alignedLines).toEqual(["l2"]);
    expect(run2.cachedAlignments).toEqual(["l1", "l3", "l4", "l5"]);
    expect(fakeTts.calls).toHaveLength(6); // 5 + 1 only!
    expect(fakeAlign.calls).toHaveLength(6);

    // --- Run 3: Regenerate l1 creates take 2 while keeping take 1 WAV on disk ---
    const l1Take1Rel = run2.wordsJson.lines.find((l) => l.lineId === "l1")!.wavFile;
    const l1Take1Abs = path.join(projectDir, "audio", l1Take1Rel);
    expect(fs.existsSync(l1Take1Abs)).toBe(true);

    const run3 = await runAudioPipeline({
      workspaceRoot,
      sourceMarkdownPath: mdCopy,
      projectDir,
      regenerateLines: ["l1"],
      ttsProvider: fakeTts,
      alignProvider: fakeAlign,
    });

    expect(run3.synthesizedLines).toEqual(["l1"]);
    expect(run3.cachedLines).toEqual(["l2", "l3", "l4", "l5"]);
    const l1Take2Rel = run3.wordsJson.lines.find((l) => l.lineId === "l1")!.wavFile;
    expect(l1Take2Rel).not.toBe(l1Take1Rel);
    expect(fs.existsSync(l1Take1Abs)).toBe(true); // old take preserved on disk!
    expect(fs.existsSync(path.join(projectDir, "audio", l1Take2Rel))).toBe(true);
  }, 30_000);

  it("retries up to 2 times on a new take when TTS produces silent audio (Section 10.1)", async () => {
    const dir = createTempDir("meocam-m2-retry-");
    const projectDir = path.join(dir, "proj");
    let l1Attempts = 0;

    const flakyTts = new FakeTtsProvider({
      onSynthesize: (req) => {
        if (req.outputPath.includes("l1-")) {
          l1Attempts += 1;
          if (l1Attempts === 1) {
            // Take 1: silent WAV -> must fail quality check and retry on take 2
            return generateSyntheticWavBuffer({ durationSec: 2.0, amplitude: 0 });
          }
        }
        return null; // default healthy WAV
      },
    });
    const fakeAlign = new FakeAlignProvider();

    const res = await runAudioPipeline({
      workspaceRoot,
      sourceMarkdownPath: exampleMdPath,
      projectDir,
      ttsProvider: flakyTts,
      alignProvider: fakeAlign,
    });

    expect(l1Attempts).toBe(2);
    expect(res.synthesizedLines).toEqual(["l1", "l2", "l3", "l4", "l5"]);
    expect(res.wordsJson.lines[0]!.wavFile).toContain("l1-t2-");
  });

  it("mixes voice with timed SFX and ducked background music at 48 kHz", () => {
    const dir = createTempDir("meocam-mix-");
    const voPath = path.join(dir, "vo.wav");
    const sfxPath = path.join(dir, "pop.wav");
    const bgmPath = path.join(dir, "bgm.wav");
    const outPath = path.join(dir, "mix.wav");

    writeFileAtomic(voPath, generateSyntheticWavBuffer({ durationSec: 3.0, frequencyHz: 260, amplitude: 0.3 }));
    writeFileAtomic(sfxPath, generateSyntheticWavBuffer({ durationSec: 0.25, frequencyHz: 720, amplitude: 0.35 }));
    writeFileAtomic(bgmPath, generateSyntheticWavBuffer({ durationSec: 1.5, frequencyHz: 140, amplitude: 0.2 }));

    const probe = mixAndNormalizeAudio({
      voWavPath: voPath,
      outMixWavPath: outPath,
      totalDurationSec: 3.0,
      sfxTracks: [{ path: sfxPath, timeSec: 1.2, gainDb: -6 }],
      musicPath: bgmPath,
    });

    expect(probe.sampleRate).toBe(48000);
    expect(probe.channels).toBe(2);
    expect(probe.durationSec).toBeGreaterThanOrEqual(2.8);
    expect(probeAudioFile(outPath).sampleRate).toBe(48000);
  });
});
