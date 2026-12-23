import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  formatErrorsForAuthor,
  generateAuthorGuide,
  loadChannel,
  loadChannels,
  loadSkills,
  parseVideoMarkdown,
} from "../src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..", "..");

function loadRepoContext() {
  return {
    skills: loadSkills(path.join(repoRoot, "skills")),
    channels: loadChannels(path.join(repoRoot, "channels")),
  };
}

describe("packages/parser — runnable example & core grammar", () => {
  it("parses skills/cartoon-3d/examples/meo-di-hoc-muon.md cleanly with exact word indices and overrides", () => {
    const ctx = loadRepoContext();
    const examplePath = path.join(repoRoot, "skills", "cartoon-3d", "examples", "meo-di-hoc-muon.md");
    const raw = fs.readFileSync(examplePath, "utf8");

    const result = parseVideoMarkdown(raw, ctx);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.bundle).not.toBeNull();

    const bundle = result.bundle!;
    expect(bundle.project.slug).toBe("meo-cam-di-hoc-muon-nam-2026");
    expect(bundle.project.skillId).toBe("cartoon-3d");
    expect(bundle.project.channelId).toBe("meo-cam");
    expect(bundle.project.size).toEqual({ width: 1080, height: 1920 });
    expect(bundle.shots.shots).toHaveLength(7);

    // Shot 1: {sfx: alarm} at end of line clamps to last display word index
    const s1 = bundle.shots.shots[0]!;
    const l1Words = bundle.script.lines[0]!.text.split(" ");
    expect(s1.events).toEqual([
      { line: "l1", word: l1Words.length - 1, type: "sfx", id: "alarm" },
    ]);

    // Shot 2: {emotion: scared} fires at word 0; [2026|...] override recorded in say.json
    const s2 = bundle.shots.shots[1]!;
    expect(s2.scene).toBe("bedroom"); // carried over from shot 1
    expect(s2.camera).toBe("closeup");
    expect(s2.events).toEqual([{ line: "l2", word: 0, type: "emotion", id: "scared" }]);
    expect(bundle.say.overrides).toEqual([
      {
        line: "l2",
        word: 7,
        display: "2026",
        spoken: "hai nghìn không trăm hai mươi sáu",
      },
    ]);
    expect(bundle.script.lines[1]!.text).toContain("2026");
    expect(bundle.say.spokenLines["l2"]).toContain("hai nghìn không trăm hai mươi sáu");
    expect(bundle.say.spokenLines["l2"]).not.toContain("2026");

    // Shot 4: dialogue-less shot uses from: null and durationSec: 2.5
    const s4 = bundle.shots.shots[3]!;
    expect(s4.from).toBeNull();
    expect(s4.durationSec).toBe(2.5);

    // Shot 6: {tts: cười} appears ONLY in spoken text, {action: meo.wave} targets actor meo
    const l5 = bundle.script.lines[4]!;
    expect(l5.text).not.toContain("[cười]");
    expect(bundle.say.spokenLines["l5"]).toContain("[cười]");
    const s6 = bundle.shots.shots[5]!;
    expect(s6.events[0]).toMatchObject({
      line: "l5",
      type: "action",
      id: "wave",
      targetActor: "meo",
    });

    // Shot 7: actor: none empties cast
    const s7 = bundle.shots.shots[6]!;
    expect(s7.actors).toEqual([]);
  });

  it("tolerates BOM, CRLF, NFD text, smart quotes, and outer ```markdown fence while keeping exact line numbers", () => {
    const ctx = loadRepoContext();
    const nfdBody = [
      "```markdown",
      "---",
      "title: “Méo Cam thử nghiệm”",
      "skill: cartoon-3d",
      "skillVersion: 1.0.0",
      "channel: meo-cam",
      "voices:",
      "  meo: PLACEHOLDER_OWNER_LOCAL_VOICE",
      "---",
      "",
      "## Cảnh 1",
      "scene: bedrom",
      "camera: wide",
      "actor: meo | center | idle | calm",
      "",
      "> meo: Xin chào buổi sáng!",
      "```",
    ]
      .join("\r\n")
      .normalize("NFD");

    const result = parseVideoMarkdown(`\uFEFF${nfdBody}`, ctx);
    expect(result.ok).toBe(false);
    // Line 12 in original raw input is `scene: bedrom` (line 1 is ```markdown)
    const sceneErr = result.errors.find((e) => e.code === "UNKNOWN_SCENE_ID");
    expect(sceneErr).toBeDefined();
    expect(sceneErr?.line).toBe(12);
    expect(sceneErr?.badValue).toBe("bedrom");
    expect(sceneErr?.suggestion).toBe("bedroom");
  });

  it("reports every error at once with exact line numbers and nearest valid suggestions on broken-sample.md", () => {
    const ctx = loadRepoContext();
    const brokenPath = path.join(repoRoot, "skills", "cartoon-3d", "examples", "broken-sample.md");
    const raw = fs.readFileSync(brokenPath, "utf8");

    const result = parseVideoMarkdown(raw, ctx);
    expect(result.ok).toBe(false);
    expect(result.bundle).toBeNull();

    const byCode = (code: string) => result.errors.find((e) => e.code === code);
    expect(byCode("UNKNOWN_FRONT_MATTER_KEY")?.line).toBe(6);
    expect(byCode("UNKNOWN_SCENE_ID")).toMatchObject({ line: 12, badValue: "bedrom", suggestion: "bedroom" });
    expect(byCode("UNKNOWN_CAMERA_ID")).toMatchObject({ line: 13, badValue: "closeupp", suggestion: "closeup" });
    expect(byCode("UNKNOWN_SLOT_ID")).toMatchObject({ line: 14, badValue: "centr", suggestion: "center" });
    expect(byCode("UNKNOWN_ACTION_ID")).toMatchObject({ line: 14, badValue: "fly" });
    expect(byCode("UNKNOWN_SHOT_KEY")).toMatchObject({ line: 15, badValue: "lighting" });
    expect(byCode("MULTIWORD_OVERRIDE_DISPLAY")?.line).toBe(17);
    expect(byCode("UNKNOWN_SFX_ID")).toMatchObject({ line: 17, badValue: "bell" });
    expect(byCode("FORBIDDEN_DURATION_WITH_DIALOGUE")?.line).toBe(21);
    expect(byCode("SPEAKER_MISSING_VOICE")).toMatchObject({ line: 23, badValue: "stranger", suggestion: "meo" });
    expect(byCode("MISSING_DURATION_WITHOUT_DIALOGUE")?.line).toBe(25);

    const authorMsg = formatErrorsForAuthor(result.errors);
    expect(authorMsg).toContain("Dòng 12");
    expect(authorMsg).toContain("bedroom");
  });

  it("rejects camera presets whose viewing angle violates character allowedAngles (Section 7)", () => {
    const ctx = loadRepoContext();
    const cartoonSkill = ctx.skills["cartoon-3d"];
    if (!cartoonSkill || !cartoonSkill.enabled) {
      throw new Error("Expected cartoon-3d to be enabled");
    }

    const customSkills = {
      ...ctx.skills,
      "cartoon-3d": {
        ...cartoonSkill,
        catalog: {
          ...cartoonSkill.catalog,
          cameras: { ...cartoonSkill.catalog.cameras, backshot: "Góc sau lưng" },
          cameraAngles: { ...cartoonSkill.catalog.cameraAngles, backshot: "back" },
        },
      },
    };

    const md = `---
title: Kiểm tra góc máy
skill: cartoon-3d
skillVersion: 1.0.0
channel: meo-cam
voices:
  meo: v1
---

## Cảnh 1
scene: bedroom
camera: backshot
actor: meo | center | idle | calm

> meo: Kiểm tra góc máy bị cấm.
`;

    const result = parseVideoMarkdown(md, { skills: customSkills, channels: ctx.channels });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === "DISALLOWED_CAMERA_ANGLE" && e.line === 12)).toBe(true);
  });

  it("emits non-blocking warnings for skillVersion mismatch, >18 words, and repeated adjacent camera", () => {
    const ctx = loadRepoContext();
    const md = `---
title: Kiểm tra cảnh báo
skill: cartoon-3d
skillVersion: 0.9.0
channel: meo-cam
voices:
  meo: v1
---

## Cảnh 1
scene: bedroom
camera: wide
actor: meo | center | talk | calm

> meo: Một hai ba bốn năm sáu bảy tám chín mười mười một mười hai mười ba mười bốn mười lăm mười sáu mười bảy.

## Cảnh 2
camera: wide

> meo: Cảnh thứ hai vẫn giữ nguyên góc máy rộng.
`;

    const result = parseVideoMarkdown(md, ctx);
    expect(result.ok).toBe(true);
    expect(result.bundle?.project.skillVersion).toBe("0.9.0"); // never rewritten silently
    const codes = new Set(result.warnings.map((w) => w.code));
    expect(codes.has("SKILL_VERSION_MISMATCH")).toBe(true);
    expect(codes.has("LONG_DIALOGUE_LINE")).toBe(true);
    expect(codes.has("SAME_ADJACENT_CAMERA")).toBe(true);
  });
});

describe("packages/parser — skill loader & guide generator", () => {
  it("disables a skill with an invalid manifest while keeping valid skills enabled (Section 6)", () => {
    const tmpSkillsDir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-skills-test-"));
    try {
      const brokenDir = path.join(tmpSkillsDir, "broken-skill");
      fs.mkdirSync(brokenDir, { recursive: true });
      fs.writeFileSync(path.join(brokenDir, "skill.json"), JSON.stringify({ id: "broken-skill" }), "utf8");

      const validDir = path.join(tmpSkillsDir, "good-skill");
      fs.mkdirSync(validDir, { recursive: true });
      fs.writeFileSync(
        path.join(validDir, "skill.json"),
        JSON.stringify({
          id: "good-skill",
          name: "Good",
          version: "1.0.0",
          schemaVersion: 1,
          engine: "playwright",
          aspect: ["9:16"],
          needsVoice: true,
          duration: { min: 15, max: 60 },
        }),
        "utf8",
      );
      fs.writeFileSync(
        path.join(validDir, "catalog.json"),
        JSON.stringify({
          scenes: { s: "scene" },
          cameras: { c: "cam" },
          slots: { center: "center" },
          actors: { meo: "meo" },
          actions: { idle: "idle" },
          emotions: { calm: "calm" },
          sfx: { pop: "pop" },
        }),
        "utf8",
      );

      const loaded = loadSkills(tmpSkillsDir);
      expect(loaded["broken-skill"]?.enabled).toBe(false);
      expect(loaded["good-skill"]?.enabled).toBe(true);
    } finally {
      fs.rmSync(tmpSkillsDir, { recursive: true, force: true });
    }
  });

  it("generates a complete Vietnamese authoring guide ending with 'Ý tưởng của video:' (Section 9.1)", () => {
    const skills = loadSkills(path.join(repoRoot, "skills"));
    const skill = skills["cartoon-3d"];
    if (!skill || !skill.enabled) {
      throw new Error("Expected cartoon-3d to be enabled");
    }
    const channel = loadChannel(path.join(repoRoot, "channels"), "meo-cam");
    const guide = generateAuthorGuide({ skill, channel });

    expect(guide).toContain("CHỈ trả về đúng nội dung file `video.md`");
    expect(guide).toContain("skillVersion`: `1.0.0`");
    expect(guide).toContain("Méo Cam Studio");
    expect(guide).toContain("`bedroom`");
    expect(guide).toContain("`closeup`");
    expect(guide).toContain("`alarm`");
    expect(guide).toContain("Méo Cam đi học muộn năm 2026");
    expect(guide.endsWith("Ý tưởng của video: ")).toBe(true);
  });
});
