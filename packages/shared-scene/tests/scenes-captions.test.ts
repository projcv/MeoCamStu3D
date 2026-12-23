import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { loadChannels, loadSkills, parseVideoMarkdown } from "@meocam/parser";
import { buildTimeline, type PerLineAudioData } from "@meocam/timeline";
import { layoutCaptionsForFrame, paginateCaptionWords, resolveSharedSceneAsset } from "../src/index.ts";
// @ts-expect-error — browser ESM module tested directly in Node/Vitest
import { buildSceneById } from "../../../skills/cartoon-3d/web/scenes.mjs";
// @ts-expect-error — browser ESM module tested directly in Node/Vitest
import { createCartoon3dStage } from "../../../skills/cartoon-3d/web/scene-runtime.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..", "..", "..");

function buildSyntheticWordsJson(markdownPath: string) {
  const raw = fs.readFileSync(markdownPath, "utf8");
  const skills = loadSkills(path.join(workspaceRoot, "skills"));
  const channels = loadChannels(path.join(workspaceRoot, "channels"));
  const parsed = parseVideoMarkdown(raw, { skills, channels });
  expect(parsed.ok, JSON.stringify(parsed.errors)).toBe(true);

  const bundle = parsed.bundle!;
  const lineAudio = new Map<string, PerLineAudioData>();
  for (const line of bundle.script.lines) {
    const tokens = line.text.trim().split(/\s+/).filter(Boolean);
    const dur = Math.max(1.2, tokens.length * 0.32);
    const step = dur / Math.max(1, tokens.length);
    lineAudio.set(line.id, {
      lineId: line.id,
      wavFile: `lines/${line.id}.wav`,
      wavAbsolutePath: `/tmp/${line.id}.wav`,
      durationSec: dur,
      matchRatio: 1,
      lowConfidence: false,
      localWords: tokens.map((text, idx) => ({
        wordIndex: idx,
        text,
        startSec: Number((idx * step).toFixed(4)),
        endSec: Number(((idx + 1) * step).toFixed(4)),
        interpolated: false,
        confidence: 0.99,
      })),
    });
  }

  return buildTimeline({ bundle, lineAudio, pauseSec: 0.3 }).wordsJson;
}

describe("cartoon-3d scenes, cameras, anchor checks & Vietnamese captions (Section 7)", () => {
  it("builds bedroom (indoor) and street (open-air outdoor, NO wall box) with >= 3 depth layers and declared anchors", () => {
    const bedroom = buildSceneById(THREE, "bedroom", { disableTextures: true });
    const street = buildSceneById(THREE, "street", { disableTextures: true });
    try {
      expect(bedroom.layerCount).toBeGreaterThanOrEqual(3);
      expect(bedroom.isOutdoor).toBe(false);
      expect(bedroom.anchors.bed).toBeDefined();
      expect(bedroom.anchors.desk).toBeDefined();
      expect(bedroom.anchors.ground).toBeDefined();

      expect(street.layerCount).toBeGreaterThanOrEqual(3);
      expect(street.isOutdoor).toBe(true);
      expect(street.wallBounds).toBeNull();
      expect(street.fog).not.toBeNull();
      expect(street.anchors.bench).toBeDefined();
      expect(street.anchors.ground).toBeDefined();
    } finally {
      bedroom.dispose();
      street.dispose();
    }
  });

  it("evaluates EVERY shot of meo-va-ban-30s.md across 2 characters, 2 scenes, and 3 cameras with 0 Section 7 failures", () => {
    const examplePath = path.join(workspaceRoot, "skills", "cartoon-3d", "examples", "meo-va-ban-30s.md");
    const wordsJson = buildSyntheticWordsJson(examplePath);

    // Ensure the 30s demo covers both characters, both scenes, and all 3 camera presets
    const usedScenes = new Set(wordsJson.shots.map((s) => s.scene));
    const usedCameras = new Set(wordsJson.shots.map((s) => s.camera));
    const usedActors = new Set(wordsJson.shots.flatMap((s) => s.actors.map((a) => a.id)));
    expect(usedScenes.has("bedroom")).toBe(true);
    expect(usedScenes.has("street")).toBe(true);
    expect(usedCameras.has("wide")).toBe(true);
    expect(usedCameras.has("medium")).toBe(true);
    expect(usedCameras.has("closeup")).toBe(true);
    expect(usedActors.has("meo")).toBe(true);
    expect(usedActors.has("ban")).toBe(true);
    expect(wordsJson.totalDurationSec).toBeGreaterThanOrEqual(22);

    const stage = createCartoon3dStage({ disableTextures: true, width: 1080, height: 1920 });
    try {
      const projectData = {
        width: 1080,
        height: 1920,
        fps: 30,
        wordsJson,
      };

      // Inspect start, middle, and end frame of EVERY shot
      for (const shot of wordsJson.shots) {
        const sampleFrames = [
          shot.startFrame,
          Math.floor((shot.startFrame + shot.endFrame) / 2),
          Math.max(shot.startFrame, shot.endFrame - 2),
        ];
        for (const f of sampleFrames) {
          const report = stage.evaluateFrame(projectData, f);
          expect(report.camera.wallPenetration, `shot ${shot.id} frame ${f} wall penetration`).toBe(false);
          expect(report.caption.overlapsFace, `shot ${shot.id} frame ${f} caption overlap`).toBe(false);
          expect(report.caption.rows.length, `shot ${shot.id} frame ${f} max 2 caption lines`).toBeLessThanOrEqual(2);
          for (const actor of report.actors) {
            expect(actor.hasProtrudingEyeMeshes, `shot ${shot.id} ${actor.id} protruding eye`).toBe(false);
            expect(actor.ok, `shot ${shot.id} frame ${f} actor ${actor.id} geometry`).toBe(true);
          }
          for (const ac of report.anchorChecks) {
            expect(ac.ok, `shot ${shot.id} frame ${f} anchor ${ac.actorId}/${ac.anchor}`).toBe(true);
          }
          expect(report.ok, `shot ${shot.id} frame ${f} overall Section 7 QA`).toBe(true);
        }
      }

      // Determinism: evaluating the same frame twice produces identical reports
      const fDet = Math.min(45, wordsJson.totalFrames - 1);
      const repA = stage.evaluateFrame(projectData, fDet);
      const repB = stage.evaluateFrame(projectData, fDet);
      expect(repA).toEqual(repB);
    } finally {
      stage.dispose();
    }
  });

  it("wraps Vietnamese captions with NFC diacritics into max 2 lines, highlights spoken word, and moves away from faces", () => {
    const words = "Hóa ra hôm nay là Chủ Nhật, hai đứa mình chạy hộc tốc đi hóng gió!"
      .split(" ")
      .map((text, idx) => ({
        lineId: "l1",
        wordIndex: idx,
        text,
        startSec: idx * 0.25,
        endSec: (idx + 1) * 0.25,
        startFrame: idx * 8,
        endFrame: (idx + 1) * 8,
        interpolated: false,
        confidence: 0.99,
      }));

    const pages = paginateCaptionWords(words, 2, 22);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    for (const p of pages) {
      expect(p.rows.length).toBeLessThanOrEqual(2);
    }

    // When a character's face sits in the lower region, captions MUST shift cleanly to avoid overlap
    const layout = layoutCaptionsForFrame(
      {
        lines: [
          {
            lineId: "l1",
            speaker: "meo",
            text: words.map((w) => w.text).join(" "),
            spokenText: words.map((w) => w.text).join(" "),
            wavFile: "lines/l1.wav",
            startSec: 0,
            endSec: 4.0,
            durationSec: 4.0,
            matchRatio: 1,
            lowConfidence: false,
            words,
          },
        ],
      },
      0.6,
      {
        actorFaceBounds: [{ minX: 0.25, maxX: 0.75, minY: 0.72, maxY: 0.94 }],
      },
    );

    expect(layout.active).toBe(true);
    expect(layout.rows.length).toBeLessThanOrEqual(2);
    expect(layout.overlapsFace).toBe(false);
    expect(layout.band).toBe("upper");
    expect(layout.rows.flat().some((w) => w.isActive)).toBe(true);
  });

  it("whitelists bundled Be Vietnam Pro fonts and cartoon-3d web modules while blocking path traversal", () => {
    expect(
      resolveSharedSceneAsset(
        "http://meocam.local/fonts/be-vietnam-pro-vietnamese-800-normal.woff2",
        workspaceRoot,
      ).allowed,
    ).toBe(true);
    expect(
      resolveSharedSceneAsset("http://meocam.local/skill/cartoon-3d/index.html", workspaceRoot).allowed,
    ).toBe(true);
    expect(
      resolveSharedSceneAsset("http://meocam.local/skill/cartoon-3d/scenes.mjs", workspaceRoot).allowed,
    ).toBe(true);
    expect(
      resolveSharedSceneAsset("http://meocam.local/skill/cartoon-3d/../../package.json", workspaceRoot).allowed,
    ).toBe(false);
    expect(
      resolveSharedSceneAsset("https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro", workspaceRoot).allowed,
    ).toBe(false);
  });
});
