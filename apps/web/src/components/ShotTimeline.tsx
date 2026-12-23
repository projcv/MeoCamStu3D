import type { PreviewTimelineModel } from "../lib/timeline-preview.ts";
import type { ProjectDetail, TimelineShot } from "../types.ts";

interface ShotTimelineProps {
  detail: ProjectDetail;
  timeline: PreviewTimelineModel | null;
  currentFrame: number;
  selectedShotId: string | null;
  onSelectShot: (shot: TimelineShot) => void;
}

function deterministicBarHeight(seed: number): number {
  const v = Math.sin(seed * 12.9898) * 43758.5453;
  const frac = v - Math.floor(v);
  return Math.round(25 + frac * 70);
}

export function ShotTimeline({
  detail,
  timeline,
  currentFrame,
  selectedShotId,
  onSelectShot,
}: ShotTimelineProps) {
  if (!timeline || timeline.wordsJson.shots.length === 0) {
    return (
      <section
        aria-label="Dòng thời gian phân cảnh"
        className="flex h-[96px] items-center justify-between border-t border-[var(--border)] bg-[var(--surface)] px-4 text-xs text-[var(--muted)]"
      >
        <span>Dòng thời gian sẽ hiển thị khi kịch bản có ít nhất một phân cảnh hợp lệ.</span>
        <span className="font-mono-code">0.0s</span>
      </section>
    );
  }

  const { shots, totalDurationSec, totalFrames } = timeline.wordsJson;
  const playheadPct = Math.min(100, Math.max(0, (currentFrame / Math.max(1, totalFrames - 1)) * 100));
  const stillMap = new Map(detail.stills.map((s) => [s.shotId, s]));

  return (
    <section
      aria-label="Dòng thời gian phân cảnh"
      className="flex h-[104px] flex-col justify-between border-t border-[var(--border)] bg-[var(--surface)] px-4 py-2"
    >
      <div className="flex items-center justify-between text-xs text-[var(--muted)]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--ink)]">Dòng thời gian</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{shots.length} cảnh</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums font-mono-code">{totalDurationSec.toFixed(1)}s</span>
          {timeline.estimated && (
            <>
              <span aria-hidden="true">·</span>
              <span>ước lượng</span>
            </>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-3 text-[11px]">
          <span>Space: phát</span>
          <span>←/→: khung</span>
          <span>Shift+←/→: chuyển cảnh</span>
        </div>
      </div>

      {/* Proportional shot track + voice waveform */}
      <div className="relative flex flex-1 items-stretch gap-1 overflow-x-auto pt-1.5">
        {shots.map((shot) => {
          const widthPct = Math.max(5, (shot.durationSec / Math.max(0.1, totalDurationSec)) * 100);
          const still = stillMap.get(shot.id);
          const isSelected = selectedShotId === shot.id || (currentFrame >= shot.startFrame && currentFrame < shot.endFrame);

          let stateTone = "bg-[var(--surface-subtle)] border-[var(--border)]";
          let stateLabel = timeline.estimated ? "Nháp" : "Có tiếng";
          if (still?.status === "flagged") {
            stateTone = "bg-[var(--danger)]/12 border-[var(--danger)]/60";
            stateLabel = "Cần sửa";
          } else if (still?.status === "approved") {
            stateTone = "bg-[var(--ok)]/12 border-[var(--ok)]/60";
            stateLabel = "Đã duyệt";
          } else if (!timeline.estimated) {
            stateTone = "bg-[var(--accent)]/10 border-[var(--accent)]/40";
          }

          return (
            <button
              key={shot.id}
              type="button"
              onClick={() => onSelectShot(shot)}
              style={{ flex: `${widthPct} 1 0%`, minWidth: "74px" }}
              className={`group relative flex flex-col justify-between overflow-hidden rounded-[6px] border px-2 py-1 text-left transition-colors ${stateTone} ${
                isSelected ? "ring-2 ring-[var(--accent)]" : "hover:border-[var(--muted)]"
              }`}
              title={`${shot.id}: ${shot.title} (${shot.durationSec.toFixed(1)}s · ${shot.scene}/${shot.camera})`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span className="truncate font-semibold text-[var(--ink)]">
                  {shot.id} · {shot.title}
                </span>
                <span className="shrink-0 font-mono-code text-[10px] text-[var(--muted)]">
                  {shot.durationSec.toFixed(1)}s
                </span>
              </div>

              {/* Voice wave preview row */}
              <div className="flex items-end justify-between gap-2">
                <span className="truncate text-[10px] text-[var(--muted)]">
                  {shot.camera} · {stateLabel}
                </span>
                {!timeline.estimated && (
                  <div className="flex h-3 items-end gap-[2px] opacity-65" aria-hidden="true">
                    {Array.from({ length: 8 }).map((_, idx) => (
                      <span
                        key={idx}
                        className="w-[2px] rounded-sm bg-[var(--accent)]"
                        style={{
                          height: `${deterministicBarHeight(shot.startFrame + idx * 7)}%`,
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </button>
          );
        })}

        {/* Playhead needle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[var(--accent)]"
          style={{ left: `${playheadPct}%` }}
        />
      </div>
    </section>
  );
}
