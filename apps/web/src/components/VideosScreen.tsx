import { useMemo, useState } from "react";
import {
  CopyPlus,
  Film,
  FolderOpen,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { formatDurationShort, formatJobStateVi } from "../lib/timeline-preview.ts";
import type { ProjectSummaryItem } from "../types.ts";

interface VideosScreenProps {
  projects: ProjectSummaryItem[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenProject: (slug: string) => void;
  onGoNew: () => void;
  onCreateExample: () => void;
  onDuplicate: (slug: string) => void;
  onOpenFolder: (slug: string) => void;
  onDelete: (slug: string) => Promise<void>;
}

type FilterTab = "all" | "active" | "done" | "interrupted";

export function VideosScreen({
  projects,
  loading,
  error,
  onRetry,
  onOpenProject,
  onGoNew,
  onCreateExample,
  onDuplicate,
  onOpenFolder,
  onDelete,
}: VideosScreenProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterTab>("all");
  const [pendingDelete, setPendingDelete] = useState<ProjectSummaryItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q) && !p.slug.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === "done") return p.state === "done" || p.hasOutMp4;
      if (filter === "interrupted") return p.state === "interrupted" || p.state === "cancelled" || p.state === "failed";
      if (filter === "active") return p.state !== "done";
      return true;
    });
  }, [projects, query, filter]);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await onDelete(pendingDelete.slug);
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink)]">
            Danh sách video
          </h1>
          <div className="mt-0.5 text-xs text-[var(--muted)]">
            {projects.length} dự án lưu cục bộ · chọn một dự án để mở bàn dựng
          </div>
        </div>
        <button
          type="button"
          onClick={onGoNew}
          className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Tạo video mới</span>
        </button>
      </header>

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-2.5">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên video..."
            aria-label="Tìm theo tên video"
            className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] pl-9 pr-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
          />
        </div>

        <div className="flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
          {(
            [
              ["all", "Tất cả"],
              ["active", "Đang làm"],
              ["done", "Hoàn tất"],
              ["interrupted", "Cần chạy tiếp"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                filter === id
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-6">
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-80 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 animate-pulse"
              >
                <div className="h-52 rounded-[6px] bg-[var(--surface-subtle)]" />
                <div className="mt-3 h-4 w-3/4 rounded bg-[var(--surface-subtle)]" />
                <div className="mt-2 h-3 w-1/2 rounded bg-[var(--surface-subtle)]" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="mx-auto max-w-lg rounded-[10px] border border-[var(--danger)]/40 bg-[var(--surface)] p-6 text-center">
            <div className="text-sm font-semibold text-[var(--danger)]">
              Không thể tải danh sách dự án
            </div>
            <p className="mt-1 text-xs text-[var(--muted)]">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 inline-flex h-9 items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]"
            >
              Thử tải lại
            </button>
          </div>
        ) : projects.length === 0 ? (
          <div className="mx-auto flex max-w-lg flex-col items-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <Film className="h-9 w-9 text-[var(--muted)]" />
            <h2 className="mt-3 text-base font-semibold text-[var(--ink)]">
              Chưa có dự án video nào
            </h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Bắt đầu bằng cách dán kịch bản <code>video.md</code> mới hoặc mở ngay ví dụ mẫu 30 giây của Méo Cam &amp; Bạn Nhỏ để dùng thử toàn bộ quy trình.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onCreateExample}
                className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
              >
                <span>Mở ví dụ mẫu 30 giây</span>
              </button>
              <button
                type="button"
                onClick={onGoNew}
                className="inline-flex h-10 items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
              >
                <span>Tạo từ hướng dẫn AI</span>
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mx-auto max-w-md rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--muted)]">
            Không tìm thấy video nào khớp bộ lọc hiện tại.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((item) => (
              <article
                key={item.slug}
                className="flex flex-col overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--muted)]"
              >
                <button
                  type="button"
                  onClick={() => onOpenProject(item.slug)}
                  className="group relative aspect-[9/16] max-h-[260px] w-full overflow-hidden bg-[#181D26] text-left"
                >
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col justify-between p-4 text-[#E8EAEF]">
                      <div className="text-[11px] text-[#A2A9B8]">
                        {item.skillId} · 9:16
                      </div>
                      <div>
                        <div className="line-clamp-3 text-sm font-semibold leading-snug text-white">
                          {item.title}
                        </div>
                        <div className="mt-1 text-[11px] text-[#A2A9B8] font-mono-code">
                          {item.shotCount} cảnh · {formatDurationShort(item.durationSec)}
                        </div>
                      </div>
                    </div>
                  )}
                </button>

                <div className="flex flex-1 flex-col justify-between space-y-3 p-3.5">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenProject(item.slug)}
                      className="line-clamp-2 text-left text-sm font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
                    >
                      {item.title}
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--muted)]">
                      <span
                        className={
                          item.state === "done"
                            ? "font-medium text-[var(--ok)]"
                            : item.state === "failed"
                              ? "font-medium text-[var(--danger)]"
                              : item.state === "interrupted" || item.state === "cancelled"
                                ? "font-medium text-[var(--warn)]"
                                : "font-medium text-[var(--ink)]"
                        }
                      >
                        {formatJobStateVi(item.state)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-code">{formatDurationShort(item.durationSec)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.shotCount} cảnh</span>
                    </div>
                    {item.resumable && (
                      <div className="mt-1 text-[11px] text-[var(--warn)]">
                        Có thể chạy tiếp ({item.completedChunks}/{item.totalChunks || "?"} chunk)
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 border-t border-[var(--border)] pt-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenProject(item.slug)}
                      className="inline-flex h-8 items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
                    >
                      Mở bàn dựng
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicate(item.slug)}
                        title="Nhân bản dự án"
                        aria-label={`Nhân bản ${item.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--muted)] hover:border-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFolder(item.slug)}
                        title="Mở thư mục dự án"
                        aria-label={`Mở thư mục ${item.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--muted)] hover:border-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(item)}
                        title="Xóa dự án"
                        aria-label={`Xóa ${item.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Confirm delete dialog */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận xóa dự án"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl space-y-3">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Xóa dự án này?
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Thư mục <code>projects/{pendingDelete.slug}</code> (gồm kịch bản, âm thanh, ảnh và video) sẽ bị xóa khỏi ổ đĩa và không thể hoàn tác.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="inline-flex h-9 items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-xs font-medium text-[var(--ink)]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="inline-flex h-9 items-center rounded-[6px] bg-[var(--danger)] px-4 text-xs font-semibold text-white disabled:opacity-50"
              >
                {deleting ? "Đang xóa..." : "Xóa vĩnh viễn"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
