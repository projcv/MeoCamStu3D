import type { WordsJson } from "@meocam/schema";

export interface CaptionPaletteConfig {
  fontFamily?: string;
  textColor?: string;
  strokeColor?: string;
  highlightColor?: string;
  maxLines?: number;
}

export interface ChannelPalette {
  primary?: string;
  secondary?: string;
  background?: string;
  caption?: CaptionPaletteConfig;
}

export interface RenderProjectInput {
  workspaceRoot: string;
  projectDir: string;
  skillId: string;
  channelId: string;
  width: number;
  height: number;
  fps: number;
  wordsJson: WordsJson;
  mixWavPath: string;
  palette?: ChannelPalette | undefined;
}

export interface RenderProgress {
  phase: "stills" | "frames" | "encode" | "qa";
  completedFrames: number;
  totalFrames: number;
  chunkIndex: number;
  totalChunks: number;
  fpsEstimate?: number | undefined;
}

export interface StillFrameRequest {
  frame: number;
  fileName: string;
  shotId?: string | undefined;
}

export interface RenderStillsOptions {
  outDir?: string | undefined;
  signal?: AbortSignal | undefined;
  onLog?: ((message: string) => void) | undefined;
}

export interface FrameSection7Report {
  ok: boolean;
  frame: number;
  timeSec: number;
  shotId: string;
  sceneId: string;
  cameraId: string;
  camera: {
    cameraId: string;
    angleId: string;
    wallPenetration: boolean;
  };
  actors: Array<{
    id: string;
    slot: string;
    action: string;
    emotion: string;
    ok: boolean;
    faceAttachedToHead: boolean;
    hasProtrudingEyeMeshes: boolean;
    allFeaturesFacingCamera: boolean;
    insideSafeArea: boolean;
    groundOffsetY: number;
    faceBounds: { minX: number; maxX: number; minY: number; maxY: number };
  }>;
  anchorChecks: Array<{
    actorId: string;
    anchor: string;
    deltaY: number;
    ok: boolean;
  }>;
  caption: {
    active: boolean;
    lineId: string | null;
    overlapsFace: boolean;
    band: string;
    rows: Array<Array<{ text: string; wordIndex: number; isActive: boolean }>>;
  };
}

export interface RenderStillEntry {
  frame: number;
  shotId?: string | undefined;
  filePath: string;
  sha256: string;
  qa: FrameSection7Report;
}

export interface RenderStillsResult {
  ok: boolean;
  stillsDir: string;
  usesHardwareGpu: boolean;
  glVendor: string;
  glRenderer: string;
  stills: RenderStillEntry[];
}

export interface RenderVideoOptions {
  outMp4Path?: string | undefined;
  chunkSize?: number | undefined;
  resume?: boolean | undefined;
  crf?: number | undefined;
  deterministicSampleFrame?: number | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((progress: RenderProgress) => void) | undefined;
  onChunkComplete?: ((chunkIndex: number, totalChunks: number) => void) | undefined;
  onLog?: ((message: string) => void) | undefined;
}

export interface VideoQaReport {
  ok: boolean;
  width: number;
  height: number;
  fps: number;
  pixFmt: string;
  videoDurationSec: number;
  audioDurationSec: number;
  avDriftSec: number;
  hasAudio: boolean;
  audioSampleRate: number;
  estimatedFrames: number;
  blackDropouts: number;
  issues: string[];
}

export interface Section7SummaryReport {
  ok: boolean;
  inspectedFrames: number;
  failedFrames: number;
  wallPenetrations: number;
  captionFaceOverlaps: number;
  actorGeometryFailures: number;
  protrudingEyeMeshesDetected: number;
  anchorFailures: number;
  sampleFailures: Array<{ frame: number; shotId: string; reason: string }>;
}

export interface ChunkManifest {
  version: number;
  inputHash: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  chunkSize: number;
  completedChunks: number[];
  updatedAt: string;
}

export interface RenderVideoResult {
  ok: boolean;
  engine: string;
  outMp4Path: string;
  framesDir: string;
  qaReportPath: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  chunkSize: number;
  totalChunks: number;
  chunksRendered: number;
  chunksReused: number;
  usesHardwareGpu: boolean;
  glVendor: string;
  glRenderer: string;
  captureElapsedSec: number;
  encodeElapsedSec: number;
  totalElapsedSec: number;
  captureFps: number;
  deterministicCheck: {
    frame: number;
    hashA: string;
    hashB: string;
    match: boolean;
  };
  videoQa: VideoQaReport;
  section7Qa: Section7SummaryReport;
}

export class RenderCancelledError extends Error {
  constructor(message = "Render cancelled via AbortSignal") {
    super(message);
    this.name = "RenderCancelledError";
  }
}

/**
 * Pluggable render engine interface (PLAN.md Section 10.4).
 * Implemented by PlaywrightRenderEngine in M3b and Remotion in M8.
 */
export interface RenderEngine {
  readonly name: string;
  stills(
    project: RenderProjectInput,
    frames: StillFrameRequest[],
    opts?: RenderStillsOptions,
  ): Promise<RenderStillsResult>;
  render(
    project: RenderProjectInput,
    opts?: RenderVideoOptions,
  ): Promise<RenderVideoResult>;
}
