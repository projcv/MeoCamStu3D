export type RailScreen = "videos" | "new" | "characters" | "skills" | "settings";
export type ProjectStep = "script" | "stills" | "render";

export interface ValidationDiagnostic {
  severity: "error" | "warning";
  line: number;
  code: string;
  message: string;
  badValue?: string;
  suggestion?: string;
}

export interface SkillCatalog {
  scenes: Record<string, string>;
  cameras: Record<string, string>;
  slots: Record<string, string>;
  actors: Record<string, string>;
  actions: Record<string, string>;
  emotions: Record<string, string>;
  sfx: Record<string, string>;
}

export interface SkillSummary {
  id: string;
  enabled: boolean;
  name: string;
  version: string;
  engine: string;
  aspect?: string[];
  duration?: { min: number; max: number };
  needsVoice?: boolean;
  reason?: string;
  hasExample: boolean;
  catalog: SkillCatalog | null;
}

export interface ChannelSummary {
  id: string;
  name: string;
  language: string;
  defaultSkill: string;
  aspect: string;
  duration: { min: number; max: number };
  voices: Record<string, string>;
  palette: {
    primary: string;
    secondary: string;
    background: string;
    caption: {
      fontFamily: string;
      textColor: string;
      strokeColor: string;
      highlightColor: string;
      maxLines: number;
    };
  };
}

export interface ActiveJobSnapshot {
  slug: string;
  kind: "voice" | "stills" | "render";
  running: boolean;
  phase: string;
  completedFrames: number;
  totalFrames: number;
  chunkIndex: number;
  totalChunks: number;
  fpsEstimate: number | null;
  startedAt: string;
  elapsedSec: number;
  etaSec: number | null;
  logs: string[];
}

export interface ProjectSummaryItem {
  slug: string;
  title: string;
  skillId: string;
  skillVersion: string;
  channelId: string;
  state: string;
  jobVersion: number;
  updatedAt: string;
  shotCount: number;
  lineCount: number;
  durationSec: number;
  hasVoice: boolean;
  hasStills: boolean;
  hasOutMp4: boolean;
  resumable: boolean;
  completedChunks: number;
  totalChunks: number;
  thumbnailUrl: string | null;
  skillVersionWarning: string | null;
  activeJob: ActiveJobSnapshot | null;
}

export interface ShotActor {
  id: string;
  slot: string;
  action: string;
  emotion: string;
}

export interface ShotEntry {
  id: string;
  title: string;
  from: { line: string; word: number } | null;
  durationSec: number | null;
  scene: string;
  camera: string;
  actors: ShotActor[];
  events: Array<{
    line: string;
    word: number;
    type: "sfx" | "emotion" | "action";
    id: string;
    targetActor?: string;
  }>;
}

export interface AlignedWord {
  lineId: string;
  wordIndex: number;
  text: string;
  startSec: number;
  endSec: number;
  startFrame: number;
  endFrame: number;
  interpolated: boolean;
  confidence: number;
}

export interface TimelineShot {
  id: string;
  title: string;
  scene: string;
  camera: string;
  actors: ShotActor[];
  startSec: number;
  endSec: number;
  durationSec: number;
  startFrame: number;
  endFrame: number;
  events: Array<{
    line: string;
    word: number;
    type: "sfx" | "emotion" | "action";
    id: string;
    targetActor?: string;
    timeSec: number;
    frame: number;
  }>;
}

export interface WordsJson {
  schemaVersion: number;
  fps: number;
  pauseSec: number;
  totalDurationSec: number;
  totalFrames: number;
  lines: Array<{
    lineId: string;
    speaker: string;
    text: string;
    spokenText: string;
    wavFile: string;
    startSec: number;
    endSec: number;
    durationSec: number;
    matchRatio: number;
    lowConfidence: boolean;
    words: AlignedWord[];
  }>;
  words: AlignedWord[];
  shots: TimelineShot[];
}

export interface StillItem {
  shotId: string;
  title: string;
  scene: string;
  camera: string;
  actors: ShotActor[];
  exists: boolean;
  url: string | null;
  status: "pending" | "approved" | "flagged";
  note: string;
}

export interface ProjectDetail {
  slug: string;
  projectDir: string;
  sourceMd: string;
  project: {
    slug: string;
    title: string;
    channelId: string;
    skillId: string;
    skillVersion: string;
    fps: number;
    size: { width: number; height: number };
    voices: Record<string, string>;
    seed: number;
  } | null;
  script: { lines: Array<{ id: string; speaker: string; text: string }> } | null;
  say: { spokenLines: Record<string, string> } | null;
  shots: { shots: ShotEntry[] } | null;
  words: WordsJson | null;
  job: {
    state: string;
    version: number;
    updatedAt: string;
    error?: { step: string; message: string; hint: string } | null;
  } | null;
  status: {
    state: string;
    resumable: boolean;
    cachedAudioLines: number;
    totalAudioLines: number;
    completedChunks: number;
    totalChunks: number;
    hasOutMp4: boolean;
    skillVersionWarning: string | null;
  };
  validation: {
    ok: boolean;
    errors: ValidationDiagnostic[];
    warnings: ValidationDiagnostic[];
    stats: {
      lineCount: number;
      shotCount: number;
      wordCount: number;
      estimatedDurationSec: number;
    };
    copyErrorsText: string;
  };
  catalog: SkillCatalog | null;
  palette: ChannelSummary["palette"] | null;
  channelVoices: Record<string, string>;
  outdatedSteps: string[];
  stills: StillItem[];
  lineAudioUrls: Record<string, string>;
  voWavUrl: string | null;
  mixWavUrl: string | null;
  outMp4Url: string | null;
  outMp4Path: string | null;
  qaReport: {
    ok: boolean;
    captureFps: number;
    totalElapsedSec: number;
    usesHardwareGpu: boolean;
    glRenderer: string;
    chunksRendered: number;
    chunksReused: number;
    totalChunks: number;
    deterministicCheck: { match: boolean };
    section7Qa: { ok: boolean; inspectedFrames: number; failedFrames: number };
    videoQa: {
      ok: boolean;
      width: number;
      height: number;
      fps: number;
      videoDurationSec: number;
      audioDurationSec: number;
      avDriftSec: number;
      blackDropouts: number;
      issues: string[];
    };
  } | null;
  logs: string[];
  activeJob: ActiveJobSnapshot | null;
}

export interface CharacterItem {
  id: string;
  displayName: string;
  role: string;
  description: string;
  allowedAngles: string[];
  defaultVoice: string;
  visualNotes?: string;
  sheetAvailable: boolean;
  sheetUrl: string | null;
  approved: boolean;
  approvalNote: string;
  approvedAt: string | null;
}

export interface StudioSettingsData {
  theme: "light" | "dark";
  defaultSkill: string;
  defaultChannel: string;
  defaultVoice: string;
  chunkSize: number;
  useFakeAudio: boolean;
  projectsRoot: string;
  workspaceRoot: string;
  hasGeminiKey: boolean;
  geminiModelMain?: string;
}

export interface GeminiGenerateResponse {
  ok: boolean;
  model: string;
  skillId: string;
  channelId: string;
  sourceMd: string;
  stats?: {
    lineCount: number;
    shotCount: number;
    wordCount: number;
    estimatedDurationSec: number;
  };
  warnings?: ValidationDiagnostic[];
  roundsUsed: number;
  repairsUsed: number;
  cached: boolean;
  project?: ProjectDetail | null;
}

export interface DoctorCheckItem {
  id: string;
  label: string;
  status: "PASS" | "WARN" | "FAIL";
  detail: string;
  fix?: string;
}

export interface DoctorReportData {
  timestamp: string;
  summary: { pass: number; warn: number; fail: number };
  checks: DoctorCheckItem[];
}
