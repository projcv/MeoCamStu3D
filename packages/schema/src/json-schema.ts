import { z } from "zod";
import {
  ChannelConfigSchema,
  ChannelPaletteSchema,
  CharacterProfileSchema,
  JobJsonSchema,
  ProjectJsonSchema,
  SayJsonSchema,
  ScriptJsonSchema,
  ShotsJsonSchema,
  SkillCatalogSchema,
  SkillManifestSchema,
  WordsJsonSchema,
} from "./schemas.ts";

export type JsonSchemaMap = Record<string, Record<string, unknown>>;

/**
 * Exports every core Zod schema to JSON Schema Draft 2020-12 from a single source (Section 3).
 */
export function exportAllJsonSchemas(): JsonSchemaMap {
  return {
    "skill.schema.json": z.toJSONSchema(SkillManifestSchema) as Record<string, unknown>,
    "catalog.schema.json": z.toJSONSchema(SkillCatalogSchema) as Record<string, unknown>,
    "channel.schema.json": z.toJSONSchema(ChannelConfigSchema) as Record<string, unknown>,
    "character.schema.json": z.toJSONSchema(CharacterProfileSchema) as Record<string, unknown>,
    "palette.schema.json": z.toJSONSchema(ChannelPaletteSchema) as Record<string, unknown>,
    "project.schema.json": z.toJSONSchema(ProjectJsonSchema) as Record<string, unknown>,
    "script.schema.json": z.toJSONSchema(ScriptJsonSchema) as Record<string, unknown>,
    "say.schema.json": z.toJSONSchema(SayJsonSchema) as Record<string, unknown>,
    "shots.schema.json": z.toJSONSchema(ShotsJsonSchema) as Record<string, unknown>,
    "job.schema.json": z.toJSONSchema(JobJsonSchema) as Record<string, unknown>,
    "words.schema.json": z.toJSONSchema(WordsJsonSchema) as Record<string, unknown>,
  };
}
