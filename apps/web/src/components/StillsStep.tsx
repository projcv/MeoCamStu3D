import { useEffect, useState } from "react";
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Flag,
  Image as ImageIcon,
  Maximize2,
  X,
} from "lucide-react";
import type { ProjectDetail, StillItem } from "../types.ts";

interface StillsStepProps {
  detail: ProjectDetail;
  activeJobRunning: boolean;
  onGenerateStills: () => void;
  onApproveStill: (shotId: string, status: "pending" | "approved" | "flagged") => void;
  onApproveAll: () => void;
  onSelectShotId: (shotId: string) => void;
}

export function StillsStep({
  detail,
  activeJobRunning,
  onGenerateStills,
  onApproveStill,
  onApproveAll,
  onSelectShotId,
}: StillsStepProps) {
  const [inspectIdx, setInspectIdx] = useState<number | null>(null);

  const stills = detail.stills;
  const generatedCount = stills.filter((s) => s.exists).length;
  const approvedCount = stills.filter((s) => s.status === "approved").length;
  const flaggedCount = stills.filter((s) => s.status === "flagged").length;

  useEffect(() => {
    if (inspectIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setInspectIdx(null);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setInspectIdx((i) => (i === null ? null : (i - 1 + stills.length) % stills.length));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setInspectIdx((i) => (i === null ? null : (i + 1) % stills.length));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inspectIdx, stills.length]);

  const inspected: StillItem | null = inspectIdx !== null ? (stills[inspectIdx] ?? null) : null;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <span className="font-semibold text-[var(--ink)]">Bảng ảnh duyệt phân cảnh</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {generatedCount}/{stills.length} ảnh
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums text-[var(--ok)] font-medium">
            {approvedCount} đã duyệt
          </span>
          {flaggedCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[var(--danger)] font-medium">
                {flaggedCount} gắn cờ
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={activeJobRunning || !detail.validation.ok}
            onClick={onGenerateStills}
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{generatedCount > 0 ? "Chụp lại ảnh xem trước" : "Tạo ảnh xem trước"}</span>
          </button>
          <button
            type="button"
            disabled={stills.length === 0}
            onClick={onApproveAll}
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--ok)]/50 bg-[var(--ok)]/10 px-3 text-xs font-medium text-[var(--ok)] hover:bg-[var(--ok)]/15 disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Duyệt tất cả</span>
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-4">
        {activeJobRunning && detail.activeJob?.kind === "stills" ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
            <div className="text-sm font-semibold text-[var(--ink)]">
              Đang chụp ảnh xem trước từng phân cảnh...
            </div>
            <div className="mt-1 text-xs text-[var(--muted)]">
              Đã chạy {detail.activeJob.elapsedSec.toFixed(1)}s · Hệ thống đang dựng khung hình giữa mỗi cảnh.
            </div>
          </div>
        ) : stills.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
            <div className="text-sm font-semibold text-[var(--ink)]">
              Chưa có phân cảnh để duyệt hình
            </div>
            <p className="mt-1 max-w-md text-xs text-[var(--muted)]">
              Hãy hoàn thiện kịch bản hợp lệ ở bước 1 trước khi tạo ảnh xem trước từng cảnh.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {stills.map((still, idx) => (
              <div
                key={still.shotId}
                className="flex flex-col overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onSelectShotId(still.shotId);
                    setInspectIdx(idx);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectShotId(still.shotId);
                      setInspectIdx(idx);
                    }
                  }}
                  className="group relative aspect-[9/16] w-full cursor-pointer overflow-hidden bg-[#181D26]"
                >
                  {still.url ? (
                    <img
                      src={still.url}
                      alt={`Ảnh xem trước ${still.shotId} — ${still.title}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-xs text-[#A2A9B8]">
                      <ImageIcon className="h-6 w-6 opacity-50" />
                      <span>Chưa chụp ảnh</span>
                      <span className="text-[11px] opacity-75">
                        {still.scene} · {still.camera}
                      </span>
                    </div>
                  )}
                  <span className="absolute right-2 top-2 rounded-[6px] bg-black/70 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Maximize2 className="h-3.5 w-3.5" />
                  </span>
                </div>

                <div className="space-y-2 p-2.5">
                  <div>
                    <div className="truncate text-xs font-semibold text-[var(--ink)]">
                      {still.shotId} · {still.title}
                    </div>
                    <div className="truncate text-[11px] text-[var(--muted)]">
                      {still.scene} · {still.camera} ·{" "}
                      {still.status === "approved"
                        ? "Đã duyệt"
                        : still.status === "flagged"
                          ? "Đã gắn cờ"
                          : "Chờ duyệt"}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onApproveStill(still.shotId, still.status === "approved" ? "pending" : "approved")
                      }
                      className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-[6px] border text-xs font-medium whitespace-nowrap ${
                        still.status === "approved"
                          ? "border-[var(--ok)] bg-[var(--ok)]/15 text-[var(--ok)]"
                          : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--ok)]"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Duyệt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onApproveStill(still.shotId, still.status === "flagged" ? "pending" : "flagged")
                      }
                      className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-[6px] border text-xs font-medium whitespace-nowrap ${
                        still.status === "flagged"
                          ? "border-[var(--danger)] bg-[var(--danger)]/15 text-[var(--danger)]"
                          : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--danger)]"
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>Gắn cờ</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Large arrow-key inspector modal */}
      {inspected && inspectIdx !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xem lớn cảnh ${inspected.shotId}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5">
              <div className="text-sm font-semibold text-[var(--ink)]">
                {inspected.shotId} · {inspected.title} ({inspected.scene} / {inspected.camera})
              </div>
              <button
                type="button"
                onClick={() => setInspectIdx(null)}
                aria-label="Đóng cửa sổ xem lớn"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 items-center justify-between gap-3 overflow-hidden bg-[#141820] p-4">
              <button
                type="button"
                onClick={() => setInspectIdx((inspectIdx - 1 + stills.length) % stills.length)}
                aria-label="Ảnh cảnh trước"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] bg-white/10 text-white hover:bg-white/20"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <div className="flex h-[68vh] items-center justify-center">
                {inspected.url ? (
                  <img
                    src={inspected.url}
                    alt={inspected.title}
                    referrerPolicy="no-referrer"
                    className="max-h-full w-auto rounded-[8px] object-contain"
                  />
                ) : (
                  <div className="text-sm text-[#A2A9B8]">
                    Chưa chụp ảnh cho cảnh {inspected.shotId}.
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setInspectIdx((inspectIdx + 1) % stills.length)}
                aria-label="Ảnh cảnh sau"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] bg-white/10 text-white hover:bg-white/20"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2.5 text-xs">
              <span className="text-[var(--muted)]">
                Dùng phím ← / → để chuyển cảnh, Esc để đóng
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onApproveStill(inspected.shotId, "approved")}
                  className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-[var(--ok)] bg-[var(--ok)]/15 px-3 font-medium text-[var(--ok)]"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Duyệt cảnh này</span>
                </button>
                <button
                  type="button"
                  onClick={() => onApproveStill(inspected.shotId, "flagged")}
                  className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-[var(--danger)] bg-[var(--danger)]/15 px-3 font-medium text-[var(--danger)]"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>Gắn cờ cần sửa</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
