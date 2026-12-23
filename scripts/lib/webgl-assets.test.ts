import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveLocalThreeAsset } from "./webgl-assets.ts";

describe("resolveLocalThreeAsset (regression for Three.js r188 split module)", () => {
  let tempDir = "";

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-three-test-"));
    fs.writeFileSync(path.join(tempDir, "three.module.js"), "export * from './three.core.js';", "utf8");
    fs.writeFileSync(path.join(tempDir, "three.core.js"), "export const REVISION = '188';", "utf8");
    fs.writeFileSync(path.join(tempDir, "secret.js"), "nope", "utf8");
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("allows three.module.js and three.core.js from meocam.local", () => {
    const mod = resolveLocalThreeAsset("http://meocam.local/three.module.js", tempDir);
    const core = resolveLocalThreeAsset("http://meocam.local/three.core.js", tempDir);
    expect(mod.allowed).toBe(true);
    expect(mod.filePath).toBe(path.join(tempDir, "three.module.js"));
    expect(core.allowed).toBe(true);
    expect(core.filePath).toBe(path.join(tempDir, "three.core.js"));
  });

  it("blocks external origins, unapproved files, and path traversal", () => {
    expect(resolveLocalThreeAsset("https://cdn.example.com/three.module.js", tempDir).allowed).toBe(false);
    expect(resolveLocalThreeAsset("http://meocam.local/secret.js", tempDir).allowed).toBe(false);
    expect(resolveLocalThreeAsset("http://meocam.local/../package.json", tempDir).allowed).toBe(false);
  });
});
