import type { WavQualityMetrics } from "@meocam/schema";
import { stripTtsCues, type AsrWord } from "@meocam/timeline";
import { writeFileAtomic } from "./atomic-fs.ts";
import { analyzeWavFile, countSpokenWords, generateSyntheticWavBuffer } from "./wav-utils.ts";

export interface PresetVoiceInfo {
  id: string;
  description: string;
}

export interface TtsSynthesizeRequest {
  text: string;
  outputPath: string;
  voice?: string | undefined;
  refAudio?: string | undefined;
  denoise?: boolean | undefined;
  take: number;
}

export interface TtsSynthesizeResult {
  outputPath: string;
  voice: string;
  elapsedSec: number;
  metrics: WavQualityMetrics;
}

export interface TtsProvider {
  readonly name: string;
  readonly modelVersion: string;
  listVoices(): Promise<PresetVoiceInfo[]>;
  synthesizeLine(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult>;
  dispose(): Promise<void>;
}

export interface AlignTranscribeRequest {
  audioPath: string;
  language?: string;
  expectedSpokenText?: string;
}

export interface AlignTranscribeResult {
  audioPath: string;
  language: string;
  durationSec: number;
  words: AsrWord[];
  elapsedSec: number;
}

export interface AlignProvider {
  readonly name: string;
  readonly modelVersion: string;
  transcribeLine(req: AlignTranscribeRequest): Promise<AlignTranscribeResult>;
  dispose(): Promise<void>;
}

export interface FakeTtsOptions {
  /** Optional hook to simulate silent/clipped/corrupt takes in tests. */
  onSynthesize?: (req: TtsSynthesizeRequest, callIndex: number) => Buffer | null;
  secondsPerWord?: number;
  leadingSilenceSec?: number;
  trailingSilenceSec?: number;
}

/**
 * Deterministic, fast, offline TTS provider for unit/integration tests and sandbox runs.
 */
export class FakeTtsProvider implements TtsProvider {
  readonly name = "fake-tts";
  readonly modelVersion = "fake-tts-1.0";
  readonly calls: TtsSynthesizeRequest[] = [];
  private readonly opts: FakeTtsOptions;

  constructor(opts: FakeTtsOptions = {}) {
    this.opts = opts;
  }

  async listVoices(): Promise<PresetVoiceInfo[]> {
    return [
      { id: "fake-meo", description: "Fake Meo Voice" },
      { id: "fake-narrator", description: "Fake Narrator Voice" },
    ];
  }

  async synthesizeLine(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult> {
    const callIndex = this.calls.length;
    this.calls.push({ ...req });

    let wavBuf = this.opts.onSynthesize?.(req, callIndex) ?? null;
    if (!wavBuf) {
      const words = Math.max(1, countSpokenWords(req.text));
      const secPerWord = this.opts.secondsPerWord ?? 0.28;
      const speechSec = Math.max(0.55, Number((words * secPerWord).toFixed(3)));
      const lead = this.opts.leadingSilenceSec ?? 0.05;
      const trail = this.opts.trailingSilenceSec ?? 0.08;
      wavBuf = generateSyntheticWavBuffer({
        durationSec: speechSec + lead + trail,
        sampleRate: 48000,
        frequencyHz: 220 + ((req.take - 1) * 35) % 140,
        amplitude: 0.26,
        leadingSilenceSec: lead,
        trailingSilenceSec: trail,
      });
    }

    writeFileAtomic(req.outputPath, wavBuf);
    const metrics = analyzeWavFile(req.outputPath);
    return {
      outputPath: req.outputPath,
      voice: req.refAudio ? `ref:${req.refAudio}` : req.voice ?? "fake-meo",
      elapsedSec: 0.01,
      metrics,
    };
  }

  async dispose(): Promise<void> {
    // Nothing to release
  }
}

export interface FakeAlignOptions {
  /** Optional custom word generator for testing partial matches / drift / low confidence. */
  transformWords?: (spokenTokens: string[], durationSec: number, req: AlignTranscribeRequest) => AsrWord[];
}

/**
 * Deterministic, fast, offline ASR provider for unit/integration tests and sandbox runs.
 */
export class FakeAlignProvider implements AlignProvider {
  readonly name = "fake-align";
  readonly modelVersion = "fake-align-1.0";
  readonly calls: AlignTranscribeRequest[] = [];
  private readonly opts: FakeAlignOptions;

  constructor(opts: FakeAlignOptions = {}) {
    this.opts = opts;
  }

  async transcribeLine(req: AlignTranscribeRequest): Promise<AlignTranscribeResult> {
    this.calls.push({ ...req });
    const metrics = analyzeWavFile(req.audioPath);
    const durationSec = Math.max(0.1, metrics.durationSec);
    const cleaned = stripTtsCues(req.expectedSpokenText ?? "");
    const tokens = cleaned ? cleaned.split(/\s+/).filter(Boolean) : ["xin", "chào"];

    let words: AsrWord[];
    if (this.opts.transformWords) {
      words = this.opts.transformWords(tokens, durationSec, req);
    } else {
      const margin = Math.min(0.04, durationSec * 0.05);
      const usable = Math.max(0.05, durationSec - margin * 2);
      const step = usable / Math.max(1, tokens.length);
      words = tokens.map((word, idx) => {
        const start = Number((margin + idx * step).toFixed(4));
        const end = Number((margin + (idx + 1) * step * 0.94).toFixed(4));
        return {
          word,
          start,
          end: Math.max(start, end),
          probability: 0.96,
        };
      });
    }

    return {
      audioPath: req.audioPath,
      language: req.language ?? "vi",
      durationSec,
      words,
      elapsedSec: 0.005,
    };
  }

  async dispose(): Promise<void> {
    // Nothing to release
  }
}
