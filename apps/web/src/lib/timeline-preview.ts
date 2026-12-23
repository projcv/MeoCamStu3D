import type { ProjectDetail, TimelineShot, WordsJson } from "../types.ts";

export interface PreviewTimelineModel {
  estimated: boolean;
  wordsJson: WordsJson;
}

const STATE_LABELS_VI: Record<string, string> = {
  draft: "Nháp",
  parsed: "Đã phân tích",
  review_script: "Chỉnh kịch bản",
  voicing: "Đang tạo giọng",
  aligning: "Đang căn từ",
  review_stills: "Chờ duyệt hình",
  rendering: "Đang xuất video",
  done: "Hoàn tất",
  failed: "Lỗi",
  cancelled: "Đã hủy",
  interrupted: "Tạm dừng giữa chừng",
  unknown: "Mới tạo",
};

export function formatJobStateVi(state: string): string {
  return STATE_LABELS_VI[state] ?? state;
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

export function formatDurationShort(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  if (safe < 60) return `${safe.toFixed(1)}s`;
  const m = Math.floor(safe / 60);
  const s = Math.round(safe % 60);
  return `${m}p ${String(s).padStart(2, "0")}s`;
}

/**
 * Returns real `words.json` when available, or constructs a deterministic estimated
 * timeline (3.3 words/sec) so the 9:16 preview and shot timeline work before voicing.
 */
export function buildPreviewTimeline(detail: ProjectDetail): PreviewTimelineModel | null {
  if (detail.words && detail.words.shots.length > 0) {
    return {
      estimated: false,
      wordsJson: detail.words,
    };
  }

  const shots = detail.shots?.shots ?? [];
  if (shots.length === 0) {
    return null;
  }

  const fps = detail.project?.fps ?? 30;
  const pauseSec = 0.3;
  const linesById = new Map((detail.script?.lines ?? []).map((l) => [l.id, l]));
  const orderedLines = detail.script?.lines ?? [];

  // Map each shot to its dialogue line range using `from`
  const lineStartShotIdx = new Map<string, number>();
  shots.forEach((s, idx) => {
    if (s.from) lineStartShotIdx.set(s.from.line, idx);
  });

  const linesPerShot: Array<Array<{ id: string; speaker: string; text: string }>> = shots.map(() => []);
  let activeShotIdx = 0;
  for (const line of orderedLines) {
    const mapped = lineStartShotIdx.get(line.id);
    if (mapped !== undefined) {
      activeShotIdx = mapped;
    }
    linesPerShot[activeShotIdx]?.push(line);
  }

  let cursorSec = 0;
  const builtLines: WordsJson["lines"] = [];
  const builtWords: WordsJson["words"] = [];
  const builtShots: TimelineShot[] = [];

  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i]!;
    const shotLines = linesPerShot[i] ?? [];
    const shotStartSec = cursorSec;

    if (shotLines.length === 0) {
      const dur = Math.max(0.5, shot.durationSec ?? 2.0);
      cursorSec += dur;
    } else {
      for (const line of shotLines) {
        const tokens = line.text.trim().split(/\s+/).filter(Boolean);
        const lineDur = Math.max(1.2, Number((tokens.length / 3.3).toFixed(2)));
        const lineStartSec = cursorSec;
        const step = lineDur / Math.max(1, tokens.length);
        const lineWords = tokens.map((word, wIdx) => {
          const wStart = Number((lineStartSec + wIdx * step).toFixed(3));
          const wEnd = Number((lineStartSec + (wIdx + 1) * step).toFixed(3));
          return {
            lineId: line.id,
            wordIndex: wIdx,
            text: word,
            startSec: wStart,
            endSec: wEnd,
            startFrame: Math.floor(wStart * fps),
            endFrame: Math.max(Math.floor(wStart * fps) + 1, Math.ceil(wEnd * fps)),
            interpolated: true,
            confidence: 0.85,
          };
        });
        builtLines.push({
          lineId: line.id,
          speaker: line.speaker,
          text: line.text,
          spokenText: detail.say?.spokenLines[line.id] ?? line.text,
          wavFile: "",
          startSec: Number(lineStartSec.toFixed(3)),
          endSec: Number((lineStartSec + lineDur).toFixed(3)),
          durationSec: lineDur,
          matchRatio: 1,
          lowConfidence: false,
          words: lineWords,
        });
        builtWords.push(...lineWords);
        cursorSec += lineDur + pauseSec;
      }
    }

    const shotEndSec = Math.max(shotStartSec + 0.5, cursorSec);
    const startFrame = Math.floor(shotStartSec * fps);
    const endFrame = Math.max(startFrame + 1, Math.round(shotEndSec * fps));

    const shotEvents = shot.events.map((ev) => {
      const targetWord = builtWords.find((w) => w.lineId === ev.line && w.wordIndex === ev.word);
      const timeSec = targetWord ? targetWord.startSec : shotStartSec;
      return {
        ...ev,
        timeSec,
        frame: Math.floor(timeSec * fps),
      };
    });

    builtShots.push({
      id: shot.id,
      title: shot.title,
      scene: shot.scene,
      camera: shot.camera,
      actors: shot.actors,
      startSec: Number(shotStartSec.toFixed(3)),
      endSec: Number(shotEndSec.toFixed(3)),
      durationSec: Number((shotEndSec - shotStartSec).toFixed(3)),
      startFrame,
      endFrame,
      events: shotEvents,
    });
  }

  // Silence unused lint if needed
  void linesById;

  const totalDurationSec = Number(Math.max(1, cursorSec).toFixed(3));
  const totalFrames = Math.max(1, Math.round(totalDurationSec * fps));

  return {
    estimated: true,
    wordsJson: {
      schemaVersion: 1,
      fps,
      pauseSec,
      totalDurationSec,
      totalFrames,
      lines: builtLines,
      words: builtWords,
      shots: builtShots,
    },
  };
}
