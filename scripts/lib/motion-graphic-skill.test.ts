import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateAuthorGuide,
  loadChannels,
  loadSkills,
  parseVideoMarkdown,
} from "@meocam/parser";
import { createStudioServer } from "../../apps/server/src/app.ts";
import {
  deriveShotChartSpec,
  layoutRemotionCaptionForFrame,
  type RemotionWordsJson,
} from "../../skills/motion-graphic/remotion/chart-data.ts";

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, "..", "..");
const tempDirs: string[] = [];

function makeTempProjectsDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-m8-skill-"));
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

describe("M8 motion-graphic Skill & Remotion Chart Spec", () => {
  it("discovers motion-graphic skill with engine='remotion' and validates the 30s chart example", () => {
    const skills = loadSkills(path.join(WORKSPACE_ROOT, "skills"));
    const channels = loadChannels(path.join(WORKSPACE_ROOT, "channels"));
    const mg = skills["motion-graphic"];

    expect(mg).toBeDefined();
    expect(mg?.enabled).toBe(true);
    if (!mg || !mg.enabled) return;

    expect(mg.manifest.engine).toBe("remotion");
    expect(mg.manifest.version).toBe("1.0.0");
    expect(Object.keys(mg.catalog.scenes)).toEqual(
      expect.arrayContaining([
        "kpi_card",
        "bar_chart",
        "line_chart",
        "donut_chart",
        "comparison_split",
      ]),
    );

    const examplePath = path.join(
      WORKSPACE_ROOT,
      "skills",
      "motion-graphic",
      "examples",
      "ngu-du-giac-bieu-do-30s.md",
    );
    const rawMd = fs.readFileSync(examplePath, "utf8");
    const parsed = parseVideoMarkdown(rawMd, { skills, channels });

    expect(parsed.ok).toBe(true);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.bundle?.project.skillId).toBe("motion-graphic");
    expect(parsed.bundle?.shots.shots).toHaveLength(5);

    const scenesUsed = parsed.bundle?.shots.shots.map((s) => s.scene);
    expect(scenesUsed).toEqual([
      "kpi_card",
      "bar_chart",
      "line_chart",
      "donut_chart",
      "comparison_split",
    ]);

    const guide = generateAuthorGuide({
      skill: mg,
      channel: channels["meo-cam"]!,
    });
    expect(guide).toContain("motion-graphic");
    expect(guide).toContain("bar_chart");
    expect(guide).toContain("donut_chart");
  });

  it("deterministically derives chart numbers, donut sums, and word-by-word captions", () => {
    const wordsJson: RemotionWordsJson = {
      fps: 30,
      totalDurationSec: 6,
      totalFrames: 180,
      shots: [
        {
          id: "s1",
          title: "Ngủ đủ 8 giờ tăng 35% hiệu suất",
          scene: "kpi_card",
          camera: "wide",
          actors: [
            { id: "chart", slot: "center", action: "countup", emotion: "surprised" },
            { id: "meo", slot: "top", action: "intro", emotion: "happy" },
          ],
          startSec: 0,
          endSec: 3,
          startFrame: 0,
          endFrame: 90,
        },
        {
          id: "s2",
          title: "Tỷ lệ phục hồi trí nhớ",
          scene: "donut_chart",
          camera: "closeup",
          actors: [
            { id: "chart", slot: "center", action: "highlight", emotion: "happy" },
            { id: "ban", slot: "top", action: "countup", emotion: "happy" },
          ],
          startSec: 3,
          endSec: 6,
          startFrame: 90,
          endFrame: 180,
        },
      ],
      lines: [
        {
          lineId: "l1",
          speaker: "meo",
          text: "Ngủ đủ 8h giúp tăng 35% tập trung!",
          spokenText: "Ngủ đủ tám giờ giúp tăng ba mươi lăm phần trăm tập trung!",
          startSec: 0.2,
          endSec: 2.5,
          words: [
            { text: "Ngủ", startSec: 0.2, endSec: 0.5, startFrame: 6, endFrame: 15 },
            { text: "đủ", startSec: 0.5, endSec: 0.8, startFrame: 15, endFrame: 24 },
            { text: "8h", startSec: 0.8, endSec: 1.2, startFrame: 24, endFrame: 36 },
            { text: "tăng", startSec: 1.2, endSec: 1.6, startFrame: 36, endFrame: 48 },
            { text: "35%", startSec: 1.6, endSec: 2.4, startFrame: 48, endFrame: 72 },
          ],
        },
        {
          lineId: "l2",
          speaker: "ban",
          text: "Hơn 65% trí nhớ được củng cố khi ngủ sâu.",
          spokenText: "Hơn sáu mươi lăm phần trăm trí nhớ được củng cố khi ngủ sâu.",
          startSec: 3.2,
          endSec: 5.6,
          words: [
            { text: "Hơn", startSec: 3.2, endSec: 3.6, startFrame: 96, endFrame: 108 },
            { text: "65%", startSec: 3.6, endSec: 4.5, startFrame: 108, endFrame: 135 },
          ],
        },
      ],
    };

    const spec1 = deriveShotChartSpec(wordsJson.shots[0]!, wordsJson.lines);
    expect(spec1.kpi.primaryValue).toBe(35);
    expect(spec1.kpi.primarySuffix).toBe("%");
    expect(spec1.hostActor).toBe("meo");

    const spec2 = deriveShotChartSpec(wordsJson.shots[1]!, wordsJson.lines);
    expect(spec2.hostActor).toBe("ban");
    expect(spec2.donutSegments[0]?.value).toBe(65);
    const donutTotal = spec2.donutSegments.reduce((acc, s) => acc + s.value, 0);
    expect(donutTotal).toBe(100);

    const captionAtFrame30 = layoutRemotionCaptionForFrame(wordsJson, 30, 30);
    expect(captionAtFrame30.active).toBe(true);
    const activeWord = captionAtFrame30.rows.flat().find((w) => w.isActive);
    expect(activeWord?.text).toBe("8h");
  });

  it("exposes motion-graphic in Editing Bench API, creates example project, and serves web preview assets", async () => {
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
      const skills = (skillsRes.json() as {
        skills: Array<{ id: string; enabled: boolean; engine: string; hasExample: boolean }>;
      }).skills;
      expect(skills).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "motion-graphic",
            enabled: true,
            engine: "remotion",
            hasExample: true,
          }),
        ]),
      );

      const created = await app.inject({
        method: "POST",
        url: "/api/projects",
        headers,
        payload: { fromExampleSkill: "motion-graphic" },
      });
      expect(created.statusCode).toBe(201);
      const createdJson = created.json() as {
        project: { skillId: string };
        validation: { ok: boolean };
      };
      expect(createdJson.project.skillId).toBe("motion-graphic");
      expect(createdJson.validation.ok).toBe(true);

      const previewHtml = await app.inject({
        method: "GET",
        url: "/studio-assets/skill/motion-graphic/index.html",
        headers,
      });
      expect(previewHtml.statusCode).toBe(200);
      expect(previewHtml.body).toContain("preview-runtime.mjs");

      const previewJs = await app.inject({
        method: "GET",
        url: "/studio-assets/skill/motion-graphic/preview-runtime.mjs",
        headers,
      });
      expect(previewJs.statusCode).toBe(200);
      expect(previewJs.body).toContain("createMotionGraphicPreviewStage");
    } finally {
      await app.close();
    }
  });
});
