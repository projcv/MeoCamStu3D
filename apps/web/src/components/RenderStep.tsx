import { useState } from "react";
import {
  Check,
  Copy,
  Film,
  FolderOpen,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import { copyTextToClipboard } from "../api.ts";
import { formatJobStateVi } from "../lib/timeline-preview.ts";
import type { ActiveJobSnapshot, ProjectDetail } from "../types.ts";

interface RenderStepProps {
  detail: ProjectDetail;
  activeJob: ActiveJobSnapshot | null;
  liveLogs: string[];
  onStartRender: (resume: boolean) => void;
  onCancelJob: () => void;
  onOpenFolder: () => void;
  onNotify: (msg: string) => void;
}

const PHASE_LABELS: Record<string, string> = {
  preparing: "Chuẩn bị",
  voicing: "Tạo giọng đọc",
  aligning: "Căn từ từng câu",
  stills: "Chụp ảnh xem trước",
  frames: "Dựng khung hình 3D",
  encode: "Ghép video MP4",
  qa: "Kiểm tra chất lượng",
  done: "Hoàn tất",
  cancelled: "Đã hủy",
  failed: "Gặp lỗi",
};

export function RenderStep({
  detail,
  activeJob,
  liveLogs,
  onStartRender,
  onCancelJob,
  onOpenFolder,
  onNotify,
}: RenderStepProps) {
  const [copiedPath, setCopiedPath] = useState(false);

  const running = Boolean(activeJob?.running);
  const progressPct =
    activeJob && activeJob.totalFrames > 0
      ? Math.min(100, Math.round((activeJob.completedFrames / activeJob.totalFrames) * 100))
      : running
        ? 12
        : detail.outMp4Url
          ? 100
          : 0;

  const logsToDisplay = liveLogs.length > 0 ? liveLogs : detail.logs;
  const qa = detail.qaReport;

  const handleCopyPath = async () => {
    if (!detail.outMp4Path) return;
    const ok = await copyTextToClipboard(detail.outMp4Path);
    if (ok) {
      setCopiedPath(true);
      onNotify("Đã sao chép đường dẫn file out.mp4.");
      window.setTimeout(() => setCopiedPath(false), 2000);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg)] p-4 space-y-4">
      {/* Status & Progress Panel */}
      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Tiến trình xuất video
            </h2>
            <div className="mt-0.5 text-xs text-[var(--muted)]">
              Trạng thái: <strong className="text-[var(--ink)]">{formatJobStateVi(detail.status.state)}</strong>
              {activeJob ? ` · Bước: ${PHASE_LABELS[activeJob.phase] ?? activeJob.phase}` : ""}
              {detail.status.totalChunks > 0
                ? ` · Chunk đã lưu: ${detail.status.completedChunks}/${detail.status.totalChunks}`
                : ""}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {running ? (
              <button
                type="button"
                onClick={onCancelJob}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--danger)] bg-[var(--danger)]/10 px-4 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/20 whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Hủy gọn</span>
              </button>
            ) : (
              <>
                {detail.status.resumable && (
                  <button
                    type="button"
                    onClick={() => onStartRender(true)}
                    disabled={!detail.validation.ok}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Chạy tiếp từ cache</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStartRender(false)}
                  disabled={!detail.validation.ok}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Xuất lại từ đầu</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Progress Bar & Metrics */}
        <div className="space-y-1.5">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] font-mono-code">
            <span>
              {activeJob && activeJob.totalFrames > 0
                ? `${activeJob.completedFrames}/${activeJob.totalFrames} khung (${progressPct}%)`
                : `${progressPct}%`}
            </span>
            <span>
              {activeJob
                ? `Đã chạy: ${activeJob.elapsedSec.toFixed(1)}s${
                    activeJob.etaSec !== null ? ` · Còn lại: ~${activeJob.etaSec.toFixed(0)}s` : ""
                  }${activeJob.fpsEstimate ? ` · ${activeJob.fpsEstimate} fps` : ""}`
                : qa
                  ? `Tổng thời gian: ${qa.totalElapsedSec}s · ${qa.captureFps} fps`
                  : "Sẵn sàng"}
            </span>
          </div>
        </div>

        {/* Error diagnostic box if last run failed */}
        {detail.job?.error && !running && (
          <div className="rounded-[8px] border border-[var(--danger)]/40 bg-[var(--danger)]/10 p-3 text-xs text-[var(--danger)]">
            <div className="font-semibold">
              Lỗi ở bước {detail.job.error.step}: {detail.job.error.message}
            </div>
            <div className="mt-1 text-[var(--ink)]">
              Cách khắc phục: {detail.job.error.hint}
            </div>
          </div>
        )}
      </div>

      {/* Finished Video Player & QA Summary */}
      {detail.outMp4Url ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr] rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mx-auto w-full max-w-[240px] overflow-hidden rounded-[8px] border border-[var(--border)] bg-black">
            <video
              controls
              src={detail.outMp4Url}
              className="aspect-[9/16] w-full object-contain"
            />
          </div>

          <div className="flex flex-col justify-between space-y-3">
            <div className="space-y-2">
              <div className="text-sm font-semibold text-[var(--ok)]">
                Video MP4 đã hoàn tất
              </div>
              {detail.outMp4Path && (
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono-code text-xs text-[var(--ink)] break-all">
                  {detail.outMp4Path}
                </div>
              )}

              {qa && (
                <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                  <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                    <div className="text-[var(--muted)]">Độ phân giải & FPS</div>
                    <div className="mt-0.5 font-mono-code font-semibold text-[var(--ink)]">
                      {qa.videoQa.width}×{qa.videoQa.height} @ {qa.videoQa.fps} fps
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                    <div className="text-[var(--muted)]">Thời lượng & lệch tiếng</div>
                    <div className="mt-0.5 font-mono-code font-semibold text-[var(--ink)]">
                      {qa.videoQa.videoDurationSec}s · lệch {qa.videoQa.avDriftSec}s
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                    <div className="text-[var(--muted)]">Phần cứng đồ họa</div>
                    <div className="mt-0.5 font-medium text-[var(--ink)] truncate">
                      {qa.usesHardwareGpu ? "GPU phần cứng" : "CPU phần mềm"}
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                    <div className="text-[var(--muted)]">Kiểm tra chất lượng</div>
                    <div className="mt-0.5 font-medium text-[var(--ink)]">
                      {qa.ok ? "Đạt tất cả tiêu chuẩn" : "Có cảnh báo cần xem"}
                    </div>
                  </div>
                </div>
              )}

              {qa && qa.videoQa.issues.length > 0 && (
                <div className="rounded-[6px] border border-[var(--warn)]/40 bg-[var(--warn)]/10 p-2.5 text-xs text-[var(--warn)]">
                  Cảnh báo kiểm tra video: {qa.videoQa.issues.join("; ")}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyPath()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
              >
                {copiedPath ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedPath ? "Đã sao chép đường dẫn" : "Sao chép đường dẫn"}</span>
              </button>
              <button
                type="button"
                onClick={onOpenFolder}
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Mở thư mục dự án</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
          <Film className="h-7 w-7 text-[var(--muted)]" />
          <div className="mt-2 text-sm font-semibold text-[var(--ink)]">
            Chưa có file video out.mp4
          </div>
          <p className="mt-1 max-w-md text-xs text-[var(--muted)]">
            Bấm nút <strong>Xuất video</strong> ở thanh trên cùng để ghép giọng đọc, hoạt hình 3D và phụ đề thành file MP4 hoàn chỉnh.
          </p>
        </div>
      )}

      {/* Readable live log viewer */}
      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
        <div className="border-b border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--ink)]">
          Nhật ký xử lý ({logsToDisplay.length} dòng)
        </div>
        <div className="max-h-56 overflow-y-auto p-3 font-mono-code text-[11px] leading-relaxed text-[var(--muted)]">
          {logsToDisplay.length === 0 ? (
            <div>Chưa có nhật ký chạy nào cho dự án này.</div>
          ) : (
            logsToDisplay.map((line, idx) => (
              <div key={idx} className="whitespace-pre-wrap break-words">
                {line}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
