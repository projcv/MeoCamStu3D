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

describe("M4 authoring guide & external-agent no-API-key repair loop (Section 9 & 14)", () => {
  it("exports a self-contained Vietnamese guide with both meo & ban voices, characters, and full valid catalog", () => {
    const skills = loadSkills(path.join(repoRoot, "skills"));
    const skill = skills["cartoon-3d"];
    if (!skill || !skill.enabled) {
      throw new Error("Expected cartoon-3d skill to be enabled");
    }
    const channel = loadChannel(path.join(repoRoot, "channels"), "meo-cam");
    const guide = generateAuthorGuide({ skill, channel });

    // Verify both characters & all 3 voices are present so external AI chats never miss 'ban'
    expect(guide).toContain("  meo: ");
    expect(guide).toContain("  ban: ");
    expect(guide).toContain("  narrator: ");
    expect(guide).toContain("**Méo Cam** (`meo`");
    expect(guide).toContain("**Bạn Nhỏ** (`ban`");

    // Verify all catalog IDs are explicitly listed
    for (const id of Object.keys(skill.catalog.scenes)) {
      expect(guide).toContain(`\`${id}\``);
    }
    for (const id of Object.keys(skill.catalog.cameras)) {
      expect(guide).toContain(`\`${id}\``);
    }
    for (const id of Object.keys(skill.catalog.actions)) {
      expect(guide).toContain(`\`${id}\``);
    }
    for (const id of Object.keys(skill.catalog.emotions)) {
      expect(guide).toContain(`\`${id}\``);
    }
    for (const id of Object.keys(skill.catalog.sfx)) {
      expect(guide).toContain(`\`${id}\``);
    }
    expect(guide.endsWith("Ý tưởng của video: ")).toBe(true);
  });

  it("converges a flawed external-agent video.md draft to 0 errors within <= 2 Copy-Errors rounds (no API key)", () => {
    const skills = loadSkills(path.join(repoRoot, "skills"));
    const channels = loadChannels(path.join(repoRoot, "channels"));
    const skill = skills["cartoon-3d"];
    const channel = channels["meo-cam"];
    if (!skill || !skill.enabled || !channel) {
      throw new Error("Expected cartoon-3d and meo-cam to load");
    }

    // Round 0: Realistic first draft written by an external AI chat from the exported guide
    // Contains common first-pass mistakes: fence wrapper, unknown scene/camera/slot/action/emotion,
    // unknown speaker, multi-word override display, missing duration on silent shot.
    const draftRound0 = [
      "```markdown",
      "---",
      "title: Méo Cam và Bạn Nhỏ ôn thi toán",
      "skill: cartoon-3d",
      "skillVersion: 1.0.0",
      "channel: meo-cam",
      "voices:",
      "  meo: PLACEHOLDER_OWNER_LOCAL_VOICE",
      "  ban: PLACEHOLDER_OWNER_LOCAL_VOICE",
      "---",
      "",
      "## Cảnh 1",
      "scene: bedrom",
      "camera: close-up",
      "actor: meo | middle | study | excited",
      "",
      "> meo: Mai kiểm tra rồi mà mình chưa thuộc bảng cửu chương [10 điểm|mười điểm] luôn!",
      "",
      "## Cảnh 2",
      "camera: medium",
      "actor: ban | right | talk | thinking",
      "",
      "> teacher: Bình tĩnh nào, chia nhỏ từng bước là nhớ liền à!",
      "",
      "## Cảnh 3",
      "scene: street",
      "camera: wide",
      "actor: meo | left | run | happy",
      "actor: ban | right | wave | happy",
      "```",
    ].join("\n");

    const res0 = parseVideoMarkdown(draftRound0, { skills, channels });
    expect(res0.ok).toBe(false);
    expect(res0.errors.length).toBeGreaterThanOrEqual(7);

    // Generate the exact "Copy errors" prompt the owner pastes back into ChatGPT / Claude / Gemini web
    const copyErrorsPrompt = formatErrorsForAuthor(res0.errors, {
      catalog: skill.catalog,
      voices: Object.keys(channel.config.voices),
      warnings: res0.warnings,
    });

    // Prompt must give exact line numbers, suggestions, AND valid catalog IDs for every broken category
    expect(copyErrorsPrompt).toContain("Dòng 13");
    expect(copyErrorsPrompt).toContain("bedroom");
    expect(copyErrorsPrompt).toContain("closeup");
    expect(copyErrorsPrompt).toContain("scene hợp lệ: bedroom, street");
    expect(copyErrorsPrompt).toContain("slot hợp lệ: left, center, right");
    expect(copyErrorsPrompt).toContain("action hợp lệ:");
    expect(copyErrorsPrompt).toContain("emotion hợp lệ:");
    expect(copyErrorsPrompt).toContain("speaker/voices hợp lệ: meo, ban, narrator");
    expect(copyErrorsPrompt).toContain("quy tắc duration");

    // Round 1: External agent applies ONLY the fixes indicated by copyErrorsPrompt
    const draftRound1 = [
      "---",
      "title: Méo Cam và Bạn Nhỏ ôn thi toán",
      "skill: cartoon-3d",
      "skillVersion: 1.0.0",
      "channel: meo-cam",
      "voices:",
      "  meo: PLACEHOLDER_OWNER_LOCAL_VOICE",
      "  ban: PLACEHOLDER_OWNER_LOCAL_VOICE",
      "---",
      "",
      "## Cảnh 1",
      "scene: bedroom",
      "camera: closeup",
      "actor: meo | center | talk | surprised",
      "",
      "> meo: Mai kiểm tra rồi mà mình chưa thuộc công thức [10|mười] điểm luôn!",
      "",
      "## Cảnh 2",
      "camera: medium",
      "actor: meo | left | idle | thinking",
      "actor: ban | right | talk | thinking",
      "",
      "> ban: Bình tĩnh nào, chia nhỏ từng bước là nhớ liền à! {sfx: pop}",
      "",
      "## Cảnh 3",
      "scene: street",
      "camera: wide",
      "duration: 2.5",
      "actor: meo | left | run | happy",
      "actor: ban | right | wave | happy",
      "",
      "## Cảnh 4",
      "camera: medium",
      "actor: meo | left | wave | happy",
      "actor: ban | right | jump | happy",
      "",
      "> meo: Ôn kiểu này chắc chắn sáng mai hai đứa làm bài cực mượt!",
    ].join("\n");

    const res1 = parseVideoMarkdown(draftRound1, { skills, channels });
    expect(res1.errors).toEqual([]);
    expect(res1.ok).toBe(true);
    expect(res1.bundle?.project.slug).toBe("meo-cam-va-ban-nho-on-thi-toan");
    expect(res1.bundle?.shots.shots).toHaveLength(4);
    expect(res1.bundle?.script.lines).toHaveLength(3);
  });
});
