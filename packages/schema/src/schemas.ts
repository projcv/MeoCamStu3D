import { z } from "zod";
import { isSafeSlug } from "./slug.ts";

export const SCHEMA_VERSION = 1 as const;

export const SemverSchema = z.string().regex(/^\d+\.\d+\.\d+$/, "Expected semver x.y.z");
export const IdStringSchema = z.string().min(1).regex(/^[a-z0-9][a-z0-9_-]*$/, "Invalid identifier");
export const SafeSlugSchema = z.string().refine(isSafeSlug, "Unsafe slug (must be lowercase ASCII [a-z0-9-])");

// --- Section 6: Skills ---

export const SkillEngineSchema = z.enum(["playwright", "remotion", "hyperframes"]);
export const AspectRatioSchema = z.enum(["9:16", "16:9"]);

export const SkillManifestSchema = z.object({
  id: IdStringSchema,
  name: z.string().min(1),
  version: SemverSchema,
  schemaVersion: z.literal(SCHEMA_VERSION),
  engine: SkillEngineSchema,
  aspect: z.array(AspectRatioSchema).min(1),
  needsVoice: z.boolean(),
  duration: z
    .object({
      min: z.number().positive(),
      max: z.number().positive(),
    })
    .refine((d) => d.max >= d.min, "duration.max must be >= duration.min"),
});

export type SkillManifest = z.infer<typeof SkillManifestSchema>;

const CatalogRecordSchema = z.record(z.string().min(1), z.string().min(1));

export const SkillCatalogSchema = z.object({
  _comment: z.string().optional(),
  scenes: CatalogRecordSchema,
  cameras: CatalogRecordSchema,
  cameraAngles: z.record(z.string().min(1), z.string().min(1)).optional(),
  slots: CatalogRecordSchema,
  actors: CatalogRecordSchema,
  actions: CatalogRecordSchema,
  emotions: CatalogRecordSchema,
  sfx: CatalogRecordSchema,
});

export type SkillCatalog = z.infer<typeof SkillCatalogSchema>;

// --- Section 7: Channel & Characters ---

export const ChannelConfigSchema = z.object({
  id: IdStringSchema,
  name: z.string().min(1),
  language: z.string().min(2),
  defaultSkill: IdStringSchema,
  aspect: AspectRatioSchema,
  duration: z
    .object({
      min: z.number().positive(),
      max: z.number().positive(),
      typical: z.number().positive().nullable().optional(),
      _typicalNote: z.string().optional(),
    })
    .refine((d) => d.max >= d.min, "duration.max must be >= duration.min"),
  voices: z.record(z.string().min(1), z.string().min(1)),
  _voicesNote: z.string().optional(),
});

export type ChannelConfig = z.infer<typeof ChannelConfigSchema>;

export const CharacterProfileSchema = z.object({
  id: IdStringSchema,
  displayName: z.string().min(1),
  role: z.string().min(1),
  description: z.string().min(1),
  allowedAngles: z.array(z.string().min(1)).min(1),
  defaultVoice: z.string().min(1),
  visualNotes: z.string().optional(),
});

export type CharacterProfile = z.infer<typeof CharacterProfileSchema>;

export const ChannelPaletteSchema = z.object({
  _status: z.string().optional(),
  primary: z.string().min(1),
  secondary: z.string().min(1),
  background: z.string().min(1),
  caption: z.object({
    fontFamily: z.string().min(1),
    textColor: z.string().min(1),
    strokeColor: z.string().min(1),
    highlightColor: z.string().min(1),
    maxLines: z.number().int().min(1).max(2),
  }),
});

export type ChannelPalette = z.infer<typeof ChannelPaletteSchema>;

// --- Section 8: Project Format ---

export const ProjectSizeSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const ProjectJsonSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  slug: SafeSlugSchema,
  title: z.string().min(1),
  channelId: IdStringSchema,
  skillId: IdStringSchema,
  skillVersion: SemverSchema,
  fps: z.number().int().min(1).max(120),
  size: ProjectSizeSchema,
  voices: z.record(z.string().min(1), z.string().min(1)),
  seed: z.number().int().nonnegative(),
});

export type ProjectJson = z.infer<typeof ProjectJsonSchema>;

export const ScriptLineSchema = z.object({
  id: z.string().regex(/^l\d+$/, "Line id must match l<number>"),
  speaker: z.string().min(1),
  text: z.string().min(1),
});

export type ScriptLine = z.infer<typeof ScriptLineSchema>;

export const ScriptJsonSchema = z.object({
  lines: z.array(ScriptLineSchema),
});

export type ScriptJson = z.infer<typeof ScriptJsonSchema>;

export const SayOverrideSchema = z.object({
  line: z.string().regex(/^l\d+$/),
  word: z.number().int().nonnegative(),
  display: z.string().min(1),
  spoken: z.string().min(1),
});

export type SayOverride = z.infer<typeof SayOverrideSchema>;

export const SayJsonSchema = z.object({
  overrides: z.array(SayOverrideSchema),
  spokenLines: z.record(z.string().min(1), z.string().min(1)),
});

export type SayJson = z.infer<typeof SayJsonSchema>;

export const ShotActorSchema = z.object({
  id: z.string().min(1),
  slot: z.string().min(1),
  action: z.string().min(1),
  emotion: z.string().min(1),
});

export type ShotActor = z.infer<typeof ShotActorSchema>;

export const ShotEventSchema = z.object({
  line: z.string().regex(/^l\d+$/),
  word: z.number().int().nonnegative(),
  type: z.enum(["sfx", "emotion", "action"]),
  id: z.string().min(1),
  targetActor: z.string().min(1).optional(),
});

export type ShotEvent = z.infer<typeof ShotEventSchema>;

export const ShotAnchorSchema = z.object({
  line: z.string().regex(/^l\d+$/),
  word: z.number().int().nonnegative(),
});

export type ShotAnchor = z.infer<typeof ShotAnchorSchema>;

export const ShotSchema = z
  .object({
    id: z.string().regex(/^s\d+$/, "Shot id must match s<number>"),
    title: z.string().min(1),
    from: ShotAnchorSchema.nullable(),
    durationSec: z.number().positive().nullable(),
    scene: z.string().min(1),
    camera: z.string().min(1),
    actors: z.array(ShotActorSchema),
    events: z.array(ShotEventSchema),
  })
  .superRefine((shot, ctx) => {
    if (shot.from === null && shot.durationSec === null) {
      ctx.addIssue({
        code: "custom",
        message: "Shot without dialogue must set a positive durationSec",
        path: ["durationSec"],
      });
    }
    if (shot.from !== null && shot.durationSec !== null) {
      ctx.addIssue({
        code: "custom",
        message: "Shot with dialogue must have durationSec set to null",
        path: ["durationSec"],
      });
    }
  });

export type Shot = z.infer<typeof ShotSchema>;

export const ShotsJsonSchema = z.object({
  shots: z.array(ShotSchema).min(1),
});

export type ShotsJson = z.infer<typeof ShotsJsonSchema>;

// --- Section 12: Job State & Diagnostics ---

export const JobStateSchema = z.enum([
  "draft",
  "parsed",
  "review_script",
  "voicing",
  "aligning",
  "review_stills",
  "rendering",
  "done",
  "failed",
  "cancelled",
  "interrupted",
]);

export type JobState = z.infer<typeof JobStateSchema>;

export const JobErrorSchema = z.object({
  step: z.string().min(1),
  message: z.string().min(1),
  hint: z.string().min(1),
});

export const JobJsonSchema = z.object({
  state: JobStateSchema,
  version: z.number().int().nonnegative(),
  updatedAt: z.string().min(1),
  error: JobErrorSchema.nullable().optional(),
});

export type JobJson = z.infer<typeof JobJsonSchema>;

export const ValidationDiagnosticSchema = z.object({
  severity: z.enum(["error", "warning"]),
  line: z.number().int().positive(),
  code: z.string().min(1),
  message: z.string().min(1),
  badValue: z.string().optional(),
  suggestion: z.string().optional(),
});

export type ValidationDiagnostic = z.infer<typeof ValidationDiagnosticSchema>;

export const ParsedProjectBundleSchema = z.object({
  project: ProjectJsonSchema,
  script: ScriptJsonSchema,
  say: SayJsonSchema,
  shots: ShotsJsonSchema,
});

export type ParsedProjectBundle = z.infer<typeof ParsedProjectBundleSchema>;

// --- M2: Audio, Alignment & Timeline ---

export const WavQualityMetricsSchema = z.object({
  durationSec: z.number().nonnegative(),
  sampleRate: z.number().int().positive(),
  channels: z.number().int().positive(),
  sampleWidth: z.number().int().positive(),
  rms: z.number().nullable(),
  peak: z.number().nullable(),
  isSilent: z.boolean(),
  isClipped: z.boolean(),
});

export type WavQualityMetrics = z.infer<typeof WavQualityMetricsSchema>;

export const AlignedWordSchema = z.object({
  lineId: z.string().regex(/^l\d+$/),
  wordIndex: z.number().int().nonnegative(),
  text: z.string().min(1),
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().nonnegative(),
  interpolated: z.boolean(),
  confidence: z.number().min(0).max(1),
});

export type AlignedWord = z.infer<typeof AlignedWordSchema>;

export const LineAlignmentSchema = z.object({
  lineId: z.string().regex(/^l\d+$/),
  speaker: z.string().min(1),
  text: z.string().min(1),
  spokenText: z.string().min(1),
  wavFile: z.string().min(1),
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
  matchRatio: z.number().min(0).max(1),
  lowConfidence: z.boolean(),
  words: z.array(AlignedWordSchema),
});

export type LineAlignment = z.infer<typeof LineAlignmentSchema>;

export const TimelineEventSchema = z.object({
  line: z.string().regex(/^l\d+$/),
  word: z.number().int().nonnegative(),
  type: z.enum(["sfx", "emotion", "action"]),
  id: z.string().min(1),
  targetActor: z.string().min(1).optional(),
  timeSec: z.number().nonnegative(),
  frame: z.number().int().nonnegative(),
});

export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const TimelineShotSchema = z.object({
  id: z.string().regex(/^s\d+$/),
  title: z.string().min(1),
  scene: z.string().min(1),
  camera: z.string().min(1),
  actors: z.array(ShotActorSchema),
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
  startFrame: z.number().int().nonnegative(),
  endFrame: z.number().int().nonnegative(),
  events: z.array(TimelineEventSchema),
});

export type TimelineShot = z.infer<typeof TimelineShotSchema>;

export const WordsJsonSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  fps: z.number().int().positive(),
  pauseSec: z.number().nonnegative(),
  totalDurationSec: z.number().positive(),
  totalFrames: z.number().int().positive(),
  lines: z.array(LineAlignmentSchema),
  words: z.array(AlignedWordSchema),
  shots: z.array(TimelineShotSchema),
});

export type WordsJson = z.infer<typeof WordsJsonSchema>;

