import {
  SCHEMA_VERSION,
  WordsJsonSchema,
  type AlignedWord,
  type LineAlignment,
  type ParsedProjectBundle,
  type TimelineEvent,
  type TimelineShot,
  type WordsJson,
} from "@meocam/schema";
import type { LocalAlignedWord } from "./align.ts";

export function secondsToFrame(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

export interface PerLineAudioData {
  lineId: string;
  wavFile: string;      // relative path inside project audio/
  wavAbsolutePath: string;
  durationSec: number;
  matchRatio: number;
  lowConfidence: boolean;
  localWords: LocalAlignedWord[];
}

export type AudioConcatSegment =
  | { type: "line"; lineId: string; wavPath: string; durationSec: number }
  | { type: "silence"; durationSec: number };

export interface BuiltTimeline {
  wordsJson: WordsJson;
  audioSegments: AudioConcatSegment[];
}

const round4 = (v: number): number => Number(v.toFixed(4));

/**
 * Builds the global frame-accurate timeline (words.json) AND the exact ordered
 * audio concatenation plan (audioSegments) so vo.wav and words.json stay locked in sync.
 */
export function buildTimeline(opts: {
  bundle: ParsedProjectBundle;
  lineAudio: Map<string, PerLineAudioData>;
  pauseSec?: number;
}): BuiltTimeline {
  const { bundle, lineAudio } = opts;
  const fps = bundle.project.fps;
  const pauseSec = opts.pauseSec ?? 0.3;

  const lineMap = new Map(bundle.script.lines.map((l) => [l.id, l]));
  const shotStartLineToShotIdx = new Map<string, number>();
  bundle.shots.shots.forEach((shot, idx) => {
    if (shot.from) {
      shotStartLineToShotIdx.set(shot.from.line, idx);
    }
  });

  // Assign each dialogue line to the shot that owns it (preserving script & shot order)
  const linesByShotIndex = new Map<number, string[]>();
  let activeDialogueShotIdx = -1;
  for (const line of bundle.script.lines) {
    const startsShotIdx = shotStartLineToShotIdx.get(line.id);
    if (startsShotIdx !== undefined) {
      activeDialogueShotIdx = startsShotIdx;
    }
    if (activeDialogueShotIdx >= 0) {
      const list = linesByShotIndex.get(activeDialogueShotIdx) ?? [];
      list.push(line.id);
      linesByShotIndex.set(activeDialogueShotIdx, list);
    }
  }

  let cursorSec = 0;
  const audioSegments: AudioConcatSegment[] = [];
  const globalLines: LineAlignment[] = [];
  const globalWords: AlignedWord[] = [];
  const wordLookup = new Map<string, AlignedWord>();
  const shotStartTimes: number[] = [];
  const shotEndTimes: number[] = [];

  for (let shotIdx = 0; shotIdx < bundle.shots.shots.length; shotIdx += 1) {
    const shot = bundle.shots.shots[shotIdx]!;

    if (shot.from === null) {
      // Dialogue-less shot: insert exact silence interval of durationSec
      const dur = shot.durationSec ?? 2;
      const startSec = round4(cursorSec);
      const endSec = round4(cursorSec + dur);
      shotStartTimes.push(startSec);
      shotEndTimes.push(endSec);
      audioSegments.push({ type: "silence", durationSec: dur });
      cursorSec = endSec;
      continue;
    }

    const ownedLineIds = linesByShotIndex.get(shotIdx) ?? [shot.from.line];
    const shotStart = round4(cursorSec);
    shotStartTimes.push(shotStart);

    for (let li = 0; li < ownedLineIds.length; li += 1) {
      const lineId = ownedLineIds[li]!;
      const scriptLine = lineMap.get(lineId);
      const audioData = lineAudio.get(lineId);
      if (!scriptLine || !audioData) {
        throw new Error(`Missing synthesized/aligned audio data for line '${lineId}'`);
      }

      const lineStartSec = round4(cursorSec);
      const lineEndSec = round4(lineStartSec + audioData.durationSec);

      const lineWords: AlignedWord[] = audioData.localWords.map((w) => {
        const gStart = round4(lineStartSec + w.startSec);
        const gEnd = round4(lineStartSec + w.endSec);
        const aligned: AlignedWord = {
          lineId,
          wordIndex: w.wordIndex,
          text: w.text,
          startSec: gStart,
          endSec: Math.max(gStart, gEnd),
          startFrame: secondsToFrame(gStart, fps),
          endFrame: Math.max(secondsToFrame(gStart, fps), secondsToFrame(gEnd, fps)),
          interpolated: w.interpolated,
          confidence: w.confidence,
        };
        wordLookup.set(`${lineId}:${w.wordIndex}`, aligned);
        globalWords.push(aligned);
        return aligned;
      });

      globalLines.push({
        lineId,
        speaker: scriptLine.speaker,
        text: scriptLine.text,
        spokenText: bundle.say.spokenLines[lineId] ?? scriptLine.text,
        wavFile: audioData.wavFile,
        startSec: lineStartSec,
        endSec: lineEndSec,
        durationSec: round4(audioData.durationSec),
        matchRatio: audioData.matchRatio,
        lowConfidence: audioData.lowConfidence,
        words: lineWords,
      });

      audioSegments.push({
        type: "line",
        lineId,
        wavPath: audioData.wavAbsolutePath,
        durationSec: audioData.durationSec,
      });
      cursorSec = lineEndSec;

      // Add pause after line if there is another line in this shot or another dialogue shot immediately following
      const hasMoreLinesInShot = li < ownedLineIds.length - 1;
      const nextShot = bundle.shots.shots[shotIdx + 1];
      const nextShotHasDialogue = Boolean(nextShot && nextShot.from !== null);
      if ((hasMoreLinesInShot || nextShotHasDialogue) && pauseSec > 0) {
        audioSegments.push({ type: "silence", durationSec: pauseSec });
        cursorSec = round4(cursorSec + pauseSec);
      }
    }

    shotEndTimes.push(round4(cursorSec));
  }

  // Build shot timeline records with anchored event timestamps & frames
  const timelineShots: TimelineShot[] = bundle.shots.shots.map((shot, idx) => {
    const startSec = shotStartTimes[idx] ?? 0;
    const endSec = shotEndTimes[idx] ?? startSec + 0.1;
    const durationSec = round4(Math.max(0.05, endSec - startSec));
    const startFrame = secondsToFrame(startSec, fps);
    const endFrame = Math.max(startFrame + 1, secondsToFrame(endSec, fps));

    const events: TimelineEvent[] = shot.events.map((ev) => {
      const targetWord = wordLookup.get(`${ev.line}:${ev.word}`);
      const timeSec = targetWord ? targetWord.startSec : startSec;
      return {
        line: ev.line,
        word: ev.word,
        type: ev.type,
        id: ev.id,
        ...(ev.targetActor ? { targetActor: ev.targetActor } : {}),
        timeSec,
        frame: secondsToFrame(timeSec, fps),
      };
    });

    return {
      id: shot.id,
      title: shot.title,
      scene: shot.scene,
      camera: shot.camera,
      actors: shot.actors,
      startSec,
      endSec,
      durationSec,
      startFrame,
      endFrame,
      events,
    };
  });

  const totalDurationSec = round4(Math.max(0.1, cursorSec));
  const totalFrames = Math.max(1, secondsToFrame(totalDurationSec, fps));

  const wordsJson = WordsJsonSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    fps,
    pauseSec,
    totalDurationSec,
    totalFrames,
    lines: globalLines,
    words: globalWords,
    shots: timelineShots,
  });

  return { wordsJson, audioSegments };
}
