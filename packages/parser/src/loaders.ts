import fs from "node:fs";
import path from "node:path";
import {
  ChannelConfigSchema,
  ChannelPaletteSchema,
  CharacterProfileSchema,
  SkillCatalogSchema,
  SkillManifestSchema,
  type ChannelConfig,
  type ChannelPalette,
  type CharacterProfile,
  type SkillCatalog,
  type SkillManifest,
} from "@meocam/schema";

export interface LoadedSkillEnabled {
  enabled: true;
  id: string;
  dir: string;
  manifest: SkillManifest;
  catalog: SkillCatalog;
  skillDoc: string;
  promptDoc: string;
  examplePath: string | null;
  exampleContent: string | null;
}

export interface LoadedSkillDisabled {
  enabled: false;
  id: string;
  dir: string;
  reason: string;
}

export type LoadedSkill = LoadedSkillEnabled | LoadedSkillDisabled;

export interface LoadedChannel {
  id: string;
  dir: string;
  config: ChannelConfig;
  styleDoc: string;
  palette: ChannelPalette;
  characters: Record<string, CharacterProfile>;
}

function readJsonFile(filePath: string): { ok: true; data: unknown } | { ok: false; error: string } {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return { ok: true, data: JSON.parse(raw) as unknown };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

function readTextOptional(filePath: string): string {
  try {
    return fs.readFileSync(filePath, "utf8").normalize("NFC");
  } catch {
    return "";
  }
}

function findFirstExample(skillDir: string): { examplePath: string | null; exampleContent: string | null } {
  const examplesDir = path.join(skillDir, "examples");
  if (!fs.existsSync(examplesDir)) {
    return { examplePath: null, exampleContent: null };
  }
  const mdFiles = fs
    .readdirSync(examplesDir)
    .filter((f) => f.endsWith(".md") && !f.toLowerCase().includes("broken"))
    .sort();

  const first = mdFiles[0];
  if (!first) {
    return { examplePath: null, exampleContent: null };
  }
  const fullPath = path.join(examplesDir, first);
  return {
    examplePath: fullPath,
    exampleContent: readTextOptional(fullPath),
  };
}

/**
 * Scans skills/*\/skill.json (Section 6).
 * An invalid manifest disables that skill and records the reason; other skills keep running.
 */
export function loadSkills(
  skillsDir: string,
  opts: { includeTemplate?: boolean } = {},
): Record<string, LoadedSkill> {
  const result: Record<string, LoadedSkill> = {};
  if (!fs.existsSync(skillsDir)) {
    return result;
  }

  const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!opts.includeTemplate && entry.name.startsWith("_")) continue;

    const dir = path.join(skillsDir, entry.name);
    const manifestPath = path.join(dir, "skill.json");
    if (!fs.existsSync(manifestPath)) {
      result[entry.name] = {
        enabled: false,
        id: entry.name,
        dir,
        reason: "Missing skill.json manifest",
      };
      continue;
    }

    const parsedManifestRaw = readJsonFile(manifestPath);
    if (!parsedManifestRaw.ok) {
      result[entry.name] = {
        enabled: false,
        id: entry.name,
        dir,
        reason: `Invalid skill.json: ${parsedManifestRaw.error}`,
      };
      continue;
    }

    const manifestValidation = SkillManifestSchema.safeParse(parsedManifestRaw.data);
    if (!manifestValidation.success) {
      const issues = manifestValidation.error.issues
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      result[entry.name] = {
        enabled: false,
        id: entry.name,
        dir,
        reason: `Invalid skill.json schema: ${issues}`,
      };
      continue;
    }

    const catalogPath = path.join(dir, "catalog.json");
    const parsedCatalogRaw = readJsonFile(catalogPath);
    if (!parsedCatalogRaw.ok) {
      result[manifestValidation.data.id] = {
        enabled: false,
        id: manifestValidation.data.id,
        dir,
        reason: `Invalid or missing catalog.json: ${parsedCatalogRaw.error}`,
      };
      continue;
    }

    const catalogValidation = SkillCatalogSchema.safeParse(parsedCatalogRaw.data);
    if (!catalogValidation.success) {
      const issues = catalogValidation.error.issues
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      result[manifestValidation.data.id] = {
        enabled: false,
        id: manifestValidation.data.id,
        dir,
        reason: `Invalid catalog.json schema: ${issues}`,
      };
      continue;
    }

    const { examplePath, exampleContent } = findFirstExample(dir);
    result[manifestValidation.data.id] = {
      enabled: true,
      id: manifestValidation.data.id,
      dir,
      manifest: manifestValidation.data,
      catalog: catalogValidation.data,
      skillDoc: readTextOptional(path.join(dir, "SKILL.md")),
      promptDoc: readTextOptional(path.join(dir, "prompt.md")),
      examplePath,
      exampleContent,
    };
  }

  return result;
}

export function loadChannel(channelsDir: string, channelId: string): LoadedChannel {
  const dir = path.join(channelsDir, channelId);
  const configPath = path.join(dir, "channel.json");
  const configRaw = readJsonFile(configPath);
  if (!configRaw.ok) {
    throw new Error(`Cannot read channel.json for '${channelId}': ${configRaw.error}`);
  }
  const config = ChannelConfigSchema.parse(configRaw.data);

  const palettePath = path.join(dir, "palette.json");
  const paletteRaw = readJsonFile(palettePath);
  if (!paletteRaw.ok) {
    throw new Error(`Cannot read palette.json for '${channelId}': ${paletteRaw.error}`);
  }
  const palette = ChannelPaletteSchema.parse(paletteRaw.data);

  const characters: Record<string, CharacterProfile> = {};
  const charactersDir = path.join(dir, "characters");
  if (fs.existsSync(charactersDir)) {
    for (const file of fs.readdirSync(charactersDir).filter((f) => f.endsWith(".json")).sort()) {
      const charRaw = readJsonFile(path.join(charactersDir, file));
      if (!charRaw.ok) {
        throw new Error(`Invalid character profile ${file}: ${charRaw.error}`);
      }
      const profile = CharacterProfileSchema.parse(charRaw.data);
      characters[profile.id] = profile;
    }
  }

  return {
    id: config.id,
    dir,
    config,
    styleDoc: readTextOptional(path.join(dir, "style.md")),
    palette,
    characters,
  };
}

export function loadChannels(channelsDir: string): Record<string, LoadedChannel> {
  const result: Record<string, LoadedChannel> = {};
  if (!fs.existsSync(channelsDir)) {
    return result;
  }
  for (const entry of fs.readdirSync(channelsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const configPath = path.join(channelsDir, entry.name, "channel.json");
    if (!fs.existsSync(configPath)) continue;
    const loaded = loadChannel(channelsDir, entry.name);
    result[loaded.id] = loaded;
  }
  return result;
}
