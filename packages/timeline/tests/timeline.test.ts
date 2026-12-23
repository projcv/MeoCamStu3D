import { describe, expect, it } from "vitest";
import type { ParsedProjectBundle } from "@meocam/schema";
import {
  alignLineWords,
  buildDisplayToSpokenMap,
  buildTimeline,
  secondsToFrame,
  stripTtsCues,
  type PerLineAudioData,
} from "../src/index.ts";

describe("packages/timeline — secondsToFrame & token mapping", () => {
  it("converts seconds to rounded integer frames at 30fps", () => {
    expect(secondsToFrame(0, 30)).toBe(0);
    expect(secondsToFrame(1, 30)).toBe(30);
    expect(secondsToFrame(0.5, 30)).toBe(15);
    expect(secondsToFrame(1.017, 30)).toBe(31);
  });

  it("strips VieNeu inline cues and maps [2026|...] display word across 7 spoken tokens", () => {
    expect(stripTtsCues("Hóa ra là Chủ Nhật! [cười]")).toBe("Hóa ra là Chủ Nhật!");

    const mapped = buildDisplayToSpokenMap("Năm 2026 tuyệt vời", [
      {
        line: "l1",
        word: 1,
        display: "2026",
        spoken: "hai nghìn không trăm hai mươi sáu",
      },
    ]);

    expect(mapped.displayWords).toEqual(["Năm", "2026", "tuyệt", "vời"]);
    expect(mapped.spokenWords).toEqual([
      "Năm",
      "hai",
      "nghìn",
      "không",
      "trăm",
      "hai",
      "mươi",
      "sáu",
      "tuyệt",
      "vời",
    ]);
    expect(mapped.spans[1]).toEqual({
      displayIndex: 1,
      displayWord: "2026",
      spokenStart: 1,
      spokenEnd: 7,
    });
  });
});

describe("packages/timeline — sequence alignment & interpolation", () => {
  it("aligns ASR words back to display text, spans multi-word overrides, and interpolates missed words", () => {
    const result = alignLineWords({
      displayText: "Năm 2026 thật vui!",
      lineOverrides: [
        {
          line: "l1",
          word: 1,
          display: "2026",
          spoken: "hai nghìn hai sáu",
        },
      ],
      // ASR misses "hai" in the middle and spells "vui" without punctuation
      asrWords: [
        { word: "Năm", start: 0.0, end: 0.3, probability: 0.99 },
        { word: "hai", start: 0.3, end: 0.55, probability: 0.95 },
        { word: "nghìn", start: 0.55, end: 0.9, probability: 0.92 },
        { word: "sáu", start: 1.2, end: 1.5, probability: 0.9 },
        { word: "thật", start: 1.5, end: 1.8, probability: 0.97 },
        { word: "vui", start: 1.8, end: 2.2, probability: 0.98 },
      ],
      durationSec: 2.3,
    });

    // Captions ALWAYS use script display text
    expect(result.words.map((w) => w.text)).toEqual(["Năm", "2026", "thật", "vui!"]);
    // "2026" spans from "hai" (0.3) through "sáu" (1.5)
    expect(result.words[1]!.startSec).toBe(0.3);
    expect(result.words[1]!.endSec).toBe(1.5);
    expect(result.words[1]!.interpolated).toBe(true); // one inner token interpolated
    expect(result.lowConfidence).toBe(false);
    expect(result.matchRatio).toBeCloseTo(6 / 7, 2);
  });

  it("flags lines below match threshold and still produces monotonic timestamps", () => {
    const result = alignLineWords({
      displayText: "Méo Cam khám phá vũ trụ",
      lineOverrides: [],
      asrWords: [{ word: "bánh", start: 0.4, end: 0.8, probability: 0.3 }],
      durationSec: 2.4,
      matchThreshold: 0.65,
    });

    expect(result.lowConfidence).toBe(true);
    expect(result.words).toHaveLength(6);
    expect(result.words[0]!.startSec).toBe(0);
    expect(result.words[5]!.endSec).toBe(2.4);
    for (let i = 1; i < result.words.length; i += 1) {
      expect(result.words[i]!.startSec).toBeGreaterThanOrEqual(result.words[i - 1]!.endSec);
    }
  });
});

describe("packages/timeline — buildTimeline", () => {
  it("computes global shot/word frames, inserts dialogue-less shots, and matches audioSegments duration", () => {
    const bundle: ParsedProjectBundle = {
      project: {
        schemaVersion: 1,
        slug: "test-video",
        title: "Test Video",
        channelId: "meo-cam",
        skillId: "cartoon-3d",
        skillVersion: "1.0.0",
        fps: 30,
        size: { width: 1080, height: 1920 },
        voices: { meo: "Minh Đức" },
        seed: 123,
      },
      script: {
        lines: [
          { id: "l1", speaker: "meo", text: "Xin chào!" },
          { id: "l2", speaker: "meo", text: "Tạm biệt!" },
        ],
      },
      say: {
        overrides: [],
        spokenLines: { l1: "Xin chào!", l2: "Tạm biệt!" },
      },
      shots: {
        shots: [
          {
            id: "s1",
            title: "Cảnh 1",
            from: { line: "l1", word: 0 },
            durationSec: null,
            scene: "bedroom",
            camera: "wide",
            actors: [],
            events: [{ line: "l1", word: 1, type: "sfx", id: "pop" }],
          },
          {
            id: "s2",
            title: "Cảnh 2 (im lặng)",
            from: null,
            durationSec: 2,
            scene: "street",
            camera: "wide",
            actors: [],
            events: [],
          },
          {
            id: "s3",
            title: "Cảnh 3",
            from: { line: "l2", word: 0 },
            durationSec: null,
            scene: "street",
            camera: "closeup",
            actors: [],
            events: [],
          },
        ],
      },
    };

    const lineAudio = new Map<string, PerLineAudioData>([
      [
        "l1",
        {
          lineId: "l1",
          wavFile: "lines/l1.wav",
          wavAbsolutePath: "/tmp/l1.wav",
          durationSec: 1.5,
          matchRatio: 1,
          lowConfidence: false,
          localWords: [
            { wordIndex: 0, text: "Xin", startSec: 0, endSec: 0.7, interpolated: false, confidence: 0.99 },
            { wordIndex: 1, text: "chào!", startSec: 0.7, endSec: 1.5, interpolated: false, confidence: 0.99 },
          ],
        },
      ],
      [
        "l2",
        {
          lineId: "l2",
          wavFile: "lines/l2.wav",
          wavAbsolutePath: "/tmp/l2.wav",
          durationSec: 1.2,
          matchRatio: 1,
          lowConfidence: false,
          localWords: [
            { wordIndex: 0, text: "Tạm", startSec: 0, endSec: 0.5, interpolated: false, confidence: 0.98 },
            { wordIndex: 1, text: "biệt!", startSec: 0.5, endSec: 1.2, interpolated: false, confidence: 0.98 },
          ],
        },
      ],
    ]);

    const built = buildTimeline({ bundle, lineAudio, pauseSec: 0.3 });
    expect(built.wordsJson.totalDurationSec).toBe(4.7);
    expect(built.wordsJson.totalFrames).toBe(141);

    // Shot 1: 0..1.5, Shot 2 (silent): 1.5..3.5, Shot 3: 3.5..4.7
    expect(built.wordsJson.shots[0]!.startFrame).toBe(0);
    expect(built.wordsJson.shots[0]!.endFrame).toBe(45);
    expect(built.wordsJson.shots[0]!.events[0]!.frame).toBe(21); // 0.7s * 30fps
    expect(built.wordsJson.shots[1]!.startSec).toBe(1.5);
    expect(built.wordsJson.shots[1]!.endSec).toBe(3.5);
    expect(built.wordsJson.shots[2]!.startSec).toBe(3.5);
    expect(built.wordsJson.shots[2]!.endSec).toBe(4.7);

    const segmentsTotal = built.audioSegments.reduce((acc, s) => acc + s.durationSec, 0);
    expect(segmentsTotal).toBeCloseTo(built.wordsJson.totalDurationSec, 4);
  });
});
