import { describe, expect, it } from "vitest";
import {
  exportAllJsonSchemas,
  isSafeSlug,
  JobJsonSchema,
  ShotSchema,
  SkillManifestSchema,
  toSafeSlug,
} from "../src/index.ts";

describe("packages/schema — slug safety", () => {
  it("converts Vietnamese text including đ/Đ to lowercase ASCII slugs", () => {
    expect(toSafeSlug("Méo Cam đi học muộn năm 2026")).toBe("meo-cam-di-hoc-muon-nam-2026");
    expect(toSafeSlug("Đường Đời Đẹp Quá!!!")).toBe("duong-doi-dep-qua");
    expect(toSafeSlug("   ")).toBe("video");
  });

  it("deduplicates colliding slugs with numeric suffixes", () => {
    const existing = ["meo-cam", "meo-cam-2"];
    expect(toSafeSlug("Méo Cam", existing)).toBe("meo-cam-3");
  });

  it("rejects path traversal and unsafe characters in isSafeSlug", () => {
    expect(isSafeSlug("meo-cam-2026")).toBe(true);
    expect(isSafeSlug("../etc/passwd")).toBe(false);
    expect(isSafeSlug("a/b")).toBe(false);
    expect(isSafeSlug("a\\b")).toBe(false);
    expect(isSafeSlug("Méo Cam")).toBe(false);
    expect(isSafeSlug("")).toBe(false);
  });
});

describe("packages/schema — Zod schemas & JSON Schema export", () => {
  it("enforces mutual exclusivity between dialogue anchor and durationSec on shots", () => {
    const validDialogueShot = ShotSchema.safeParse({
      id: "s1",
      title: "Cảnh 1",
      from: { line: "l1", word: 0 },
      durationSec: null,
      scene: "bedroom",
      camera: "wide",
      actors: [],
      events: [],
    });
    expect(validDialogueShot.success).toBe(true);

    const validSilentShot = ShotSchema.safeParse({
      id: "s2",
      title: "Cảnh 2",
      from: null,
      durationSec: 2.5,
      scene: "street",
      camera: "wide",
      actors: [],
      events: [],
    });
    expect(validSilentShot.success).toBe(true);

    const badBoth = ShotSchema.safeParse({
      id: "s3",
      title: "Cảnh 3",
      from: { line: "l1", word: 0 },
      durationSec: 2,
      scene: "street",
      camera: "wide",
      actors: [],
      events: [],
    });
    expect(badBoth.success).toBe(false);

    const badNeither = ShotSchema.safeParse({
      id: "s4",
      title: "Cảnh 4",
      from: null,
      durationSec: null,
      scene: "street",
      camera: "wide",
      actors: [],
      events: [],
    });
    expect(badNeither.success).toBe(false);
  });

  it("validates skill manifests and job states", () => {
    expect(
      SkillManifestSchema.safeParse({
        id: "cartoon-3d",
        name: "Hoạt hình 2D trong thế giới 3D",
        version: "1.0.0",
        schemaVersion: 1,
        engine: "playwright",
        aspect: ["9:16"],
        needsVoice: true,
        duration: { min: 15, max: 90 },
      }).success,
    ).toBe(true);

    expect(
      JobJsonSchema.safeParse({
        state: "parsed",
        version: 1,
        updatedAt: "2026-12-23T00:00:00.000Z",
        error: null,
      }).success,
    ).toBe(true);
  });

  it("exports Draft 2020-12 JSON Schemas from a single Zod source", () => {
    const schemas = exportAllJsonSchemas();
    expect(Object.keys(schemas)).toContain("project.schema.json");
    expect(Object.keys(schemas)).toContain("shots.schema.json");
    expect(Object.keys(schemas)).toContain("skill.schema.json");
    expect(schemas["project.schema.json"]?.["$schema"]).toBe(
      "https://json-schema.org/draft/2020-12/schema",
    );
  });
});
