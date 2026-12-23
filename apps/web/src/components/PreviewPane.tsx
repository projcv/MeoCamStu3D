import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatTimecode, type PreviewTimelineModel } from "../lib/timeline-preview.ts";
import type { ProjectDetail, TimelineShot } from "../types.ts";

interface PreviewPaneProps {
  detail: ProjectDetail;
  timeline: PreviewTimelineModel | null;
  currentFrame: number;
  isPlaying: boolean;
  onChangeFrame: (frame: number) => void;
  onTogglePlay: () => void;
  onStepShot: (delta: number) => void;
}

interface SkillIframeWindow extends Window {
  __CARTOON_3D_READY?: boolean;
  init?: (data: unknown) => Promise<{ ok: boolean }>;
  renderFrame?: (frame: number) => Promise<unknown>;
}

const PREVIEW_W = 360;
const PREVIEW_H = 640;

export function PreviewPane({
  detail,
  timeline,
  currentFrame,
  isPlaying,
  onChangeFrame,
  onTogglePlay,
  onStepShot,
}: PreviewPaneProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [safeArea, setSafeArea] = useState(false);
  const [muted, setMuted] = useState(false);
  const [iframeState, setIframeState] = useState<"loading" | "ready" | "fallback">("loading");
  const initHashRef = useRef<string>("");

  const fps = timeline?.wordsJson.fps ?? detail.project?.fps ?? 30;
  const totalFrames = timeline?.wordsJson.totalFrames ?? 1;
  const totalDurationSec = timeline?.wordsJson.totalDurationSec ?? 0;
  const clampedFrame = Math.min(Math.max(0, currentFrame), Math.max(0, totalFrames - 1));
  const currentSec = clampedFrame / fps;

  const activeShot: TimelineShot | null = useMemo(() => {
    if (!timeline) return null;
    const shots = timeline.wordsJson.shots;
    return (
      shots.find((s) => clampedFrame >= s.startFrame && clampedFrame < s.endFrame) ??
      shots[shots.length - 1] ??
      null
    );
  }, [timeline, clampedFrame]);

  const activeLine = useMemo(() => {
    if (!timeline) return null;
    return (
      timeline.wordsJson.lines.find(
        (l) => currentSec >= l.startSec && currentSec <= l.endSec + 0.08,
      ) ?? null
    );
  }, [timeline, currentSec]);

  const activeWord = useMemo(() => {
    if (!activeLine) return null;
    return (
      activeLine.words.find(
        (w) => clampedFrame >= w.startFrame && clampedFrame <= w.endFrame,
      ) ?? null
    );
  }, [activeLine, clampedFrame]);

  const activeStill = useMemo(() => {
    if (!activeShot) return null;
    return detail.stills.find((s) => s.shotId === activeShot.id && s.exists) ?? null;
  }, [detail.stills, activeShot]);

  const skillId = detail.project?.skillId ?? "cartoon-3d";
  const iframeSrc = `/studio-assets/skill/${encodeURIComponent(skillId)}/index.html`;

  const timelineKey = useMemo(() => {
    if (!timeline) return "";
    return JSON.stringify({
      slug: detail.slug,
      skillId,
      totalFrames: timeline.wordsJson.totalFrames,
      shots: timeline.wordsJson.shots.map((s) => `${s.id}:${s.scene}:${s.camera}:${s.startFrame}:${s.endFrame}:${s.actors.map((a) => `${a.id}-${a.slot}-${a.action}-${a.emotion}`).join(",")}`),
      words: timeline.wordsJson.words.length,
    });
  }, [detail.slug, skillId, timeline]);

  // Initialize sandboxed WebGL skill iframe when loaded or timeline changes
  useEffect(() => {
    if (!timeline || !timelineKey) return;
    let cancelled = false;
    let timer: number | null = null;

    const tryInit = async (attempt = 0) => {
      if (cancelled) return;
      const win = iframeRef.current?.contentWindow as SkillIframeWindow | null;
      if (!win || !win.__CARTOON_3D_READY || typeof win.init !== "function") {
        if (attempt < 25) {
          timer = window.setTimeout(() => void tryInit(attempt + 1), 160);
        } else {
          setIframeState("fallback");
        }
        return;
      }

      try {
        if (initHashRef.current !== timelineKey) {
          await win.init({
            width: PREVIEW_W,
            height: PREVIEW_H,
            fps,
            wordsJson: timeline.wordsJson,
            palette: detail.palette ?? null,
          });
          initHashRef.current = timelineKey;
        }
        if (typeof win.renderFrame === "function") {
          await win.renderFrame(clampedFrame);
        }
        if (!cancelled) {
          setIframeState("ready");
        }
      } catch {
        if (!cancelled) {
          setIframeState("fallback");
        }
      }
    };

    void tryInit(0);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [timeline, timelineKey, fps, detail.palette]);

  // Render exact frame inside sandboxed iframe on frame change
  useEffect(() => {
    if (iframeState !== "ready") return;
    const win = iframeRef.current?.contentWindow as SkillIframeWindow | null;
    if (win && typeof win.renderFrame === "function") {
      void win.renderFrame(clampedFrame).catch(() => setIframeState("fallback"));
    }
  }, [iframeState, clampedFrame]);

  // Playback loop synced with mix.wav audio when available
  useEffect(() => {
    const audio = audioRef.current;
    if (!isPlaying) {
      if (audio && !audio.paused) audio.pause();
      return;
    }

    if (audio && detail.mixWavUrl && !timeline?.estimated) {
      audio.muted = muted;
      if (Math.abs(audio.currentTime - currentSec) > 0.15) {
        audio.currentTime = Math.min(currentSec, Math.max(0, (audio.duration || totalDurationSec) - 0.05));
      }
      void audio.play().catch(() => undefined);
    }

    let rafId = 0;
    let lastTs = performance.now();
    let accFrame = clampedFrame;

    const tick = (now: number) => {
      if (audio && detail.mixWavUrl && !timeline?.estimated && !audio.paused) {
        const nextFrame = Math.floor(audio.currentTime * fps);
        if (nextFrame >= totalFrames - 1) {
          onChangeFrame(0);
          onTogglePlay();
          return;
        }
        onChangeFrame(nextFrame);
      } else {
        const dt = (now - lastTs) / 1000;
        lastTs = now;
        accFrame += dt * fps;
        if (accFrame >= totalFrames - 1) {
          onChangeFrame(0);
          onTogglePlay();
          return;
        }
        onChangeFrame(Math.floor(accFrame));
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (audio && !audio.paused) audio.pause();
    };
  }, [isPlaying, detail.mixWavUrl, timeline?.estimated, muted, fps, totalFrames]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted]);

  return (
    <aside
      aria-label="Xem trước khung hình 9:16"
      className="flex h-full flex-col border-l border-[var(--border)] bg-[var(--surface)]"
    >
      {/* Preview top strip */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-[var(--ink)]">
            Xem trước 9:16
          </div>
          <div className="truncate text-[11px] text-[var(--muted)]">
            {timeline
              ? timeline.estimated
                ? "Thời lượng ước lượng (chưa tạo giọng)"
                : "Đồng bộ giọng đọc thực"
              : "Chưa có phân cảnh hợp lệ"}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setSafeArea((v) => !v)}
            title="Bật/tắt lưới vùng an toàn 9:16"
            aria-pressed={safeArea}
            className={`inline-flex h-8 items-center gap-1 rounded-[6px] border px-2 text-xs font-medium whitespace-nowrap transition-colors ${
              safeArea
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
                : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
            }`}
          >
            <Grid2x2 className="h-3.5 w-3.5" />
            <span>An toàn</span>
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            title={muted ? "Bật tiếng" : "Tắt tiếng"}
            aria-label={muted ? "Bật tiếng" : "Tắt tiếng"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* 9:16 Stage container */}
      <div className="flex flex-1 items-center justify-center overflow-hidden bg-[var(--bg)] p-3">
        <div
          className="relative aspect-[9/16] h-full max-h-[540px] w-auto overflow-hidden rounded-[10px] border border-[var(--border)] bg-[#141820]"
        >
          {/* Real sandboxed WebGL skill preview iframe */}
          {timeline && (
            <iframe
              ref={iframeRef}
              title="Khung xem trước cảnh hoạt hình"
              src={iframeSrc}
              sandbox="allow-scripts allow-same-origin"
              className={`h-full w-full border-0 transition-opacity ${
                iframeState === "ready" ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              style={{ width: "100%", height: "100%" }}
            />
          )}

          {/* Fallback when WebGL is loading or unavailable (e.g. headless test browser) */}
          {(!timeline || iframeState !== "ready") && (
            <div className="absolute inset-0 flex flex-col justify-between bg-[#1B2230] p-4 text-[#E8EAEF]">
              {activeStill?.url ? (
                <img
                  src={activeStill.url}
                  alt={`Cảnh ${activeShot?.title ?? ""}`}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-2 text-center">
                  <div className="text-xs font-medium text-[#A2A9B8]">
                    {activeShot
                      ? `${activeShot.id.toUpperCase()} · ${activeShot.scene} · ${activeShot.camera}`
                      : "Chưa có cảnh"}
                  </div>
                  <div className="text-base font-semibold text-white">
                    {activeShot?.title ?? "Nhập kịch bản để xem trước"}
                  </div>
                  {activeShot && activeShot.actors.length > 0 && (
                    <div className="mt-1 space-y-1 text-xs text-[#CBD2E1]">
                      {activeShot.actors.map((a) => (
                        <div key={`${a.id}-${a.slot}`}>
                          {a.id} ({a.slot}) · {a.action} · {a.emotion}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Synced Vietnamese caption preview in fallback mode */}
              {activeLine && (
                <div className="relative z-10 rounded-[6px] bg-black/75 px-3 py-2 text-center text-sm font-semibold leading-snug text-white">
                  {activeLine.words.map((w) => {
                    const isCurrent = activeWord?.wordIndex === w.wordIndex;
                    return (
                      <span
                        key={`${w.lineId}-${w.wordIndex}`}
                        style={{ color: isCurrent ? "#FF8A45" : "#FFFFFF" }}
                      >
                        {w.text}{" "}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Safe-area 9:16 guide overlay */}
          {safeArea && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20"
            >
              <div className="absolute inset-x-[6%] top-[10%] bottom-[22%] border border-dashed border-[#FF8A45]/90" />
              <div className="absolute inset-x-[8%] bottom-[12%] h-[10%] border border-dashed border-[#3CC4B4]/90 bg-[#3CC4B4]/10" />
              <span className="absolute left-[7%] top-[10.5%] bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
                Vùng an toàn 9:16
              </span>
              <span className="absolute left-[9%] bottom-[12.5%] bg-black/70 px-1.5 py-0.5 text-[10px] text-[#3CC4B4]">
                Vùng phụ đề
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Audio element for synced mix playback */}
      {detail.mixWavUrl && (
        <audio ref={audioRef} src={detail.mixWavUrl} preload="metadata" className="hidden" />
      )}

      {/* Transport & frame scrubber */}
      <div className="border-t border-[var(--border)] px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-code">
          <span>
            {formatTimecode(currentSec)} / {formatTimecode(totalDurationSec)}
          </span>
          <span>
            Khung {clampedFrame + 1}/{totalFrames}
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(0, totalFrames - 1)}
          value={clampedFrame}
          onChange={(e) => onChangeFrame(Number(e.target.value))}
          aria-label="Thanh tua khung hình"
          className="w-full accent-[var(--accent)] cursor-pointer"
        />

        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onStepShot(-1)}
              title="Cảnh trước (Shift + ←)"
              aria-label="Cảnh trước"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeFrame(Math.max(0, clampedFrame - 1))}
              title="Lùi 1 khung (←)"
              aria-label="Lùi 1 khung"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onTogglePlay}
            title="Phát / Tạm dừng (Space)"
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? "Tạm dừng" : "Phát thử"}</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeFrame(Math.min(totalFrames - 1, clampedFrame + 1))}
              title="Tiến 1 khung (→)"
              aria-label="Tiến 1 khung"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onStepShot(1)}
              title="Cảnh sau (Shift + →)"
              aria-label="Cảnh sau"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {activeShot && (
          <div className="truncate text-[11px] text-[var(--muted)]">
            {activeShot.id} · {activeShot.title} · {activeShot.scene} / {activeShot.camera}
          </div>
        )}
      </div>
    </aside>
  );
}
