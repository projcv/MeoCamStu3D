import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateAuthorGuide,
  loadChannels,
  loadSkills,
  parseVideoMarkdown,
} from "@meocam/parser";
import { resolveSharedSceneAsset } from "@meocam/shared-scene";
import { buildTimeline, type PerLineAudioData } from "@meocam/timeline";
import { createStudioServer } from "../../apps/server/src/app.ts";
// @ts-expect-error Pure browser ESM module loaded directly in Node for headless Section 7 verification
import { createStickmanStage } from "../../skills/stickman/web/scene-runtime.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, "..", "..");
const SKILLS_DIR = path.join(WORKSPACE_ROOT, "skills");
const CHANNELS_DIR = path.join(WORKSPACE_ROOT, "channels");

const tempDirs: string[] = [];

function makeTempProjectsDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-m6-stickman-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("M6 stickman skill (added without changing core)", () => {
  it("is discovered cleanly by core loadSkills() with valid manifest, catalog, and example", () => {
    const skills = loadSkills(SKILLS_DIR);
    const stickman = skills["stickman"];
    expect(stickman).toBeDefined();
    expect(stickman?.enabled).toBe(true);
    if (!stickman || !stickman.enabled) return;

    expect(stickman.manifest.id).toBe("stickman");
    expect(stickman.manifest.engine).toBe("playwright");
    expect(Object.keys(stickman.catalog.scenes)).toEqual(
      expect.arrayContaining(["whiteboard", "notebook", "street"]),
    );
    expect(Object.keys(stickman.catalog.cameras)).toEqual(
      expect.arrayContaining(["wide", "medium", "closeup"]),
    );
    expect(Object.keys(stickman.catalog.actors)).toEqual(
      expect.arrayContaining(["meo", "ban"]),
    );
    expect(Object.keys(stickman.catalog.actions)).toEqual(
      expect.arrayContaining(["idle", "talk", "point", "think", "celebrate", "shrug", "run", "wave"]),
    );
    expect(stickman.exampleContent?.length ?? 0).toBeGreaterThan(100);
  });

  it("parses vi-sao-troi-xanh-30s.md with 0 errors and generates a complete Vietnamese guide", () => {
    const skills = loadSkills(SKILLS_DIR);
    const channels = loadChannels(CHANNELS_DIR);
    const examplePath = path.join(
      WORKSPACE_ROOT,
      "skills",
      "stickman",
      "examples",
      "vi-sao-troi-xanh-30s.md",
    );
    const sourceMd = fs.readFileSync(examplePath, "utf8");

    const parsed = parseVideoMarkdown(sourceMd, { skills, channels });
    expect(parsed.ok, JSON.stringify(parsed.errors)).toBe(true);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.bundle?.project.skillId).toBe("stickman");
    expect(parsed.bundle?.shots.shots.length).toBe(8);

    const stickman = skills["stickman"];
    const channel = channels["meo-cam"];
    expect(stickman?.enabled).toBe(true);
    expect(channel).toBeDefined();
    if (!stickman || !stickman.enabled || !channel) return;

    const guide = generateAuthorGuide({ skill: stickman, channel });
    expect(guide).toContain("skill: stickman");
    expect(guide).toContain("whiteboard");
    expect(guide).toContain("notebook");
    expect(guide).toContain("street");
    expect(guide).toContain("celebrate");
  });

  it("resolves all stickman browser runtime assets strictly under http://meocam.local/skill/stickman/", () => {
    for (const rel of ["index.html", "scene-runtime.mjs", "scenes.mjs", "stickman-rig.mjs"]) {
      const res = resolveSharedSceneAsset(
        `http://meocam.local/skill/stickman/${rel}`,
        WORKSPACE_ROOT,
      );
      expect(res.allowed, rel).toBe(true);
      expect(res.filePath).toBeDefined();
    }

    const blockedTraversal = resolveSharedSceneAsset(
      "http://meocam.local/skill/stickman/../../package.json",
      WORKSPACE_ROOT,
    );
    expect(blockedTraversal.allowed).toBe(false);

    // Regression: top-level importmap in index.html must resolve relative shared-scene imports
    // under http://meocam.local/ without duplicate normalized keys overwriting Playwright routes
    const indexHtml = fs.readFileSync(
      path.join(WORKSPACE_ROOT, "skills", "stickman", "web", "index.html"),
      "utf8",
    );
    const mapMatch = /<script type="importmap">([\s\S]*?)<\/script>/.exec(indexHtml);
    expect(mapMatch).not.toBeNull();
    const importMap = JSON.parse(mapMatch![1]!) as {
      imports: Record<string, string>;
      scopes?: Record<string, Record<string, string>>;
    };

    const playwrightBase = "http://meocam.local/skill/stickman/index.html";
    const normalizedTopKeys = new Map<string, string>();
    for (const [k, v] of Object.entries(importMap.imports)) {
      const normKey = new URL(k, playwrightBase).href;
      expect(normalizedTopKeys.has(normKey), `Duplicate normalized importmap key: ${normKey}`).toBe(
        false,
      );
      normalizedTopKeys.set(normKey, new URL(v, playwrightBase).href);
    }

    for (const mod of ["easing.mjs", "captions.mjs"]) {
      const specifier = new URL(
        `../../../packages/shared-scene/src/browser/${mod}`,
        "http://meocam.local/skill/stickman/scene-runtime.mjs",
      ).href;
      const mappedUrl = normalizedTopKeys.get(specifier);
      expect(mappedUrl).toBe(`http://meocam.local/shared-scene/${mod}`);
      expect(resolveSharedSceneAsset(mappedUrl!, WORKSPACE_ROOT).allowed).toBe(true);
    }

    expect(importMap.scopes?.["/studio-assets/"]?.["/packages/shared-scene/src/browser/easing.mjs"]).toBe(
      "/studio-assets/shared-scene/easing.mjs",
    );
    expect(importMap.scopes?.["/studio-assets/"]?.["/packages/shared-scene/src/browser/captions.mjs"]).toBe(
      "/studio-assets/shared-scene/captions.mjs",
    );
  });

  it("evaluates every shot of vi-sao-troi-xanh-30s.md with 0 Section 7 failures and strict determinism", () => {
    const skills = loadSkills(SKILLS_DIR);
    const channels = loadChannels(CHANNELS_DIR);
    const examplePath = path.join(
      WORKSPACE_ROOT,
      "skills",
      "stickman",
      "examples",
      "vi-sao-troi-xanh-30s.md",
    );
    const sourceMd = fs.readFileSync(examplePath, "utf8");
    const parsed = parseVideoMarkdown(sourceMd, { skills, channels });
    expect(parsed.ok).toBe(true);
    const bundle = parsed.bundle!;

    const lineAudio = new Map<string, PerLineAudioData>();
    for (const line of bundle.script.lines) {
      const tokens = line.text.trim().split(/\s+/).filter(Boolean);
      const dur = Math.max(1.2, tokens.length * 0.3);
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

    const wordsJson = buildTimeline({ bundle, lineAudio, pauseSec: 0.3 }).wordsJson;

    const projectData = {
      width: 1080,
      height: 1920,
      fps: 30,
      wordsJson,
      palette: channels["meo-cam"]?.palette ?? null,
    };

    const stage = createStickmanStage({ width: 1080, height: 1920 });

    const seenScenes = new Set<string>();
    const seenCameras = new Set<string>();
    let inspectedFrames = 0;

    for (const shot of wordsJson.shots) {
      const sampleFrames = [
        shot.startFrame,
        Math.floor((shot.startFrame + shot.endFrame) / 2),
        Math.max(shot.startFrame, shot.endFrame - 1),
      ];
      for (const f of sampleFrames) {
        const report = stage.evaluateFrame(projectData, f);
        inspectedFrames += 1;
        seenScenes.add(report.sceneId);
        seenCameras.add(report.cameraId);

        expect(report.ok, `Frame ${f} (${report.shotId}) failed QA: ${JSON.stringify(report)}`).toBe(
          true,
        );
        expect(report.sceneLayerCount).toBeGreaterThanOrEqual(3);
        expect(report.camera.wallPenetration).toBe(false);
        expect(report.caption.overlapsFace).toBe(false);
        for (const actor of report.actors) {
          expect(actor.faceAttachedToHead).toBe(true);
          expect(actor.hasProtrudingEyeMeshes).toBe(false);
          expect(actor.insideSafeArea).toBe(true);
        }
        for (const anchor of report.anchorChecks) {
          expect(anchor.ok).toBe(true);
          expect(anchor.deltaY).toBeLessThanOrEqual(0.03);
        }
      }
    }

    expect(inspectedFrames).toBeGreaterThanOrEqual(24);
    expect(Array.from(seenScenes).sort()).toEqual(["notebook", "street", "whiteboard"]);
    expect(Array.from(seenCameras).sort()).toEqual(["closeup", "medium", "wide"]);

    // Strict determinism across non-sequential frame seeks
    const frameA1 = stage.evaluateFrame(projectData, 42);
    stage.evaluateFrame(projectData, Math.max(0, wordsJson.totalFrames - 5));
    const frameA2 = stage.evaluateFrame(projectData, 42);
    expect(frameA2).toEqual(frameA1);
  });

  it("works immediately through the unchanged local Studio server API & Preview asset route", async () => {
    const projectsRoot = makeTempProjectsDir();
    const { app } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
    });
    const headers = { host: "127.0.0.1:4310" };

    try {
      const skillsRes = await app.inject({ method: "GET", url: "/api/skills", headers });
      expect(skillsRes.statusCode).toBe(200);
      const skills = (skillsRes.json() as { skills: Array<{ id: string; enabled: boolean }> }).skills;
      expect(skills.some((s) => s.id === "stickman" && s.enabled)).toBe(true);

      const created = await app.inject({
        method: "POST",
        url: "/api/projects",
        headers,
        payload: { fromExampleSkill: "stickman" },
      });
      expect(created.statusCode).toBe(201);
      const detail = created.json() as { slug: string; project: { skillId: string } };
      expect(detail.project.skillId).toBe("stickman");

      const previewHtml = await app.inject({
        method: "GET",
        url: "/studio-assets/skill/stickman/index.html",
        headers,
      });
      expect(previewHtml.statusCode).toBe(200);
      expect(previewHtml.body).toContain("/studio-assets/skill/stickman/scene-runtime.mjs");
      expect(previewHtml.body).toContain("/studio-assets/shared-scene/easing.mjs");
    } finally {
      await app.close();
    }
  });
});
