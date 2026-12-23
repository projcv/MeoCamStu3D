import fs from "node:fs";
import path from "node:path";

const ALLOWED_THREE_BUILD = new Set(["three.module.js", "three.core.js"]);
const ALLOWED_SHARED_SCENE = new Set([
  "easing.mjs",
  "character-presets.mjs",
  "character-rig.mjs",
  "studio-lighting.mjs",
  "captions.mjs",
]);

const ALLOWED_FONTS = new Set([
  "be-vietnam-pro-vietnamese-600-normal.woff2",
  "be-vietnam-pro-vietnamese-700-normal.woff2",
  "be-vietnam-pro-vietnamese-800-normal.woff2",
  "be-vietnam-pro-latin-600-normal.woff2",
  "be-vietnam-pro-latin-700-normal.woff2",
  "be-vietnam-pro-latin-800-normal.woff2",
  "be-vietnam-pro-latin-ext-600-normal.woff2",
  "be-vietnam-pro-latin-ext-700-normal.woff2",
  "be-vietnam-pro-latin-ext-800-normal.woff2",
]);

const SKILL_ID_RE = /^[a-z0-9-]+$/;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

export interface SharedSceneAssetResolution {
  allowed: boolean;
  filePath?: string;
  contentType?: string;
}

/**
 * Strictly whitelists local browser assets served under http://meocam.local/
 * inside Playwright so external network access remains 100% blocked (Section 12).
 */
export function resolveSharedSceneAsset(
  urlString: string,
  workspaceRoot: string,
): SharedSceneAssetResolution {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return { allowed: false };
  }

  if (parsed.protocol !== "http:" || parsed.hostname !== "meocam.local") {
    return { allowed: false };
  }

  const cleanPath = parsed.pathname.replace(/^\/+/, "");

  // Reject any raw dot-segments early
  if (cleanPath.split("/").some((seg) => seg === "." || seg === "..")) {
    return { allowed: false };
  }

  // 1. Core Three.js ES modules
  if (ALLOWED_THREE_BUILD.has(cleanPath)) {
    const baseDir = path.resolve(workspaceRoot, "node_modules", "three", "build");
    const candidate = path.resolve(baseDir, cleanPath);
    if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "application/javascript; charset=utf-8",
      };
    }
    return { allowed: false };
  }

  // 2. RoomEnvironment addon
  if (cleanPath === "three-addons/RoomEnvironment.js") {
    const candidate = path.resolve(
      workspaceRoot,
      "node_modules",
      "three",
      "examples",
      "jsm",
      "environments",
      "RoomEnvironment.js",
    );
    if (fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "application/javascript; charset=utf-8",
      };
    }
    return { allowed: false };
  }

  // 3. Shared-scene browser ES modules
  if (cleanPath.startsWith("shared-scene/")) {
    const fileName = cleanPath.slice("shared-scene/".length);
    if (!ALLOWED_SHARED_SCENE.has(fileName)) {
      return { allowed: false };
    }
    const baseDir = path.resolve(
      workspaceRoot,
      "packages",
      "shared-scene",
      "src",
      "browser",
    );
    const candidate = path.resolve(baseDir, fileName);
    if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "application/javascript; charset=utf-8",
      };
    }
    return { allowed: false };
  }

  // 4. Offline self-hosted Vietnamese caption fonts (@fontsource/be-vietnam-pro)
  if (cleanPath.startsWith("fonts/")) {
    const fileName = cleanPath.slice("fonts/".length);
    if (!ALLOWED_FONTS.has(fileName)) {
      return { allowed: false };
    }
    const baseDir = path.resolve(
      workspaceRoot,
      "node_modules",
      "@fontsource",
      "be-vietnam-pro",
      "files",
    );
    const candidate = path.resolve(baseDir, fileName);
    if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "font/woff2",
      };
    }
    return { allowed: false };
  }

  // 5. Skill web runtime files strictly inside skills/<skillId>/web/
  if (cleanPath.startsWith("skill/")) {
    const rest = cleanPath.slice("skill/".length);
    const slashIdx = rest.indexOf("/");
    if (slashIdx <= 0) {
      return { allowed: false };
    }
    const skillId = rest.slice(0, slashIdx);
    const relFile = rest.slice(slashIdx + 1);
    if (!SKILL_ID_RE.test(skillId) || !relFile) {
      return { allowed: false };
    }
    const ext = path.extname(relFile).toLowerCase();
    const contentType = CONTENT_TYPES[ext];
    if (!contentType) {
      return { allowed: false };
    }
    const baseDir = path.resolve(workspaceRoot, "skills", skillId, "web");
    const candidate = path.resolve(baseDir, relFile);
    if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType,
      };
    }
    return { allowed: false };
  }

  return { allowed: false };
}
