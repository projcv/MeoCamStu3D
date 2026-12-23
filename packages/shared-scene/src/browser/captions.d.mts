import type { WordsJson } from "@meocam/schema";
import type { FaceBounds2D } from "../rig-types.ts";

export interface CaptionStyleConfig {
  fontFamily?: string;
  textColor?: string;
  strokeColor?: string;
  highlightColor?: string;
  backdropColor?: string;
  maxLines?: number;
  maxCharsPerLine?: number;
}

export interface CaptionLayoutWord {
  text: string;
  wordIndex: number;
  isActive: boolean;
}

export interface CaptionFrameLayout {
  active: boolean;
  lineId: string | null;
  speaker: string | null;
  rows: CaptionLayoutWord[][];
  activeWordIndex: number;
  bounds: FaceBounds2D | null;
  overlapsFace: boolean;
  band: string;
}

export declare const DEFAULT_CAPTION_STYLE: Required<CaptionStyleConfig>;

export declare function paginateCaptionWords(
  words: ReadonlyArray<{ text: string; startSec: number; endSec: number }>,
  maxLines?: number,
  maxCharsPerLine?: number,
): Array<{
  rows: Array<Array<{ text: string; displayText: string; indexInLine: number; startSec: number; endSec: number }>>;
  startSec: number;
  endSec: number;
  wordIndices: Set<number>;
}>;

export declare function layoutCaptionsForFrame(
  wordsJson: Pick<WordsJson, "lines"> | null | undefined,
  timeSec: number,
  opts?: {
    style?: CaptionStyleConfig;
    actorFaceBounds?: readonly FaceBounds2D[];
  },
): CaptionFrameLayout;

export declare function drawCaptionsOnCanvas(
  ctx: unknown,
  layout: CaptionFrameLayout,
  width: number,
  height: number,
  customStyle?: CaptionStyleConfig,
): void;
