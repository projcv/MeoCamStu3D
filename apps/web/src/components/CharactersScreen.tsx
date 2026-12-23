import { Check, RefreshCw, User } from "lucide-react";
import type { CharacterItem } from "../types.ts";

interface CharactersScreenProps {
  characters: CharacterItem[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onToggleApproval: (id: string, approved: boolean) => Promise<void>;
}

export function CharactersScreen({
  characters,
  loading,
  error,
  onRetry,
  onToggleApproval,
}: CharactersScreenProps) {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink)]">
            Hồ sơ nhân vật
          </h1>
          <div className="mt-0.5 text-xs text-[var(--muted)]">
            Bảng kiểm tra góc mặt &amp; cảm xúc của các nhân vật định kỳ kênh Méo Cam Studio
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Làm mới</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-6">
        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-72 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
            <div className="h-72 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-[10px] border border-[var(--danger)]/40 bg-[var(--surface)] p-6 text-center text-xs text-[var(--danger)]">
            {error}
          </div>
        ) : characters.length === 0 ? (
          <div className="mx-auto max-w-md rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--muted)]">
            Chưa có hồ sơ nhân vật nào trong thư mục <code>channels/meo-cam/characters</code>.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {characters.map((c) => (
              <article
                key={c.id}
                className="flex flex-col overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
              >
                <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink)]">
                      {c.displayName}
                    </h2>
                    <div className="mt-0.5 text-xs text-[var(--muted)]">
                      ID: <code className="font-mono-code">{c.id}</code> · Vai trò: {c.role} · Trạng thái:{" "}
                      <span className={c.approved ? "font-medium text-[var(--ok)]" : "font-medium text-[var(--warn)]"}>
                        {c.approved ? "Đã duyệt tạo hình" : "Chưa duyệt"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onToggleApproval(c.id, !c.approved)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium whitespace-nowrap ${
                      c.approved
                        ? "border-[var(--ok)] bg-[var(--ok)]/15 text-[var(--ok)]"
                        : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--ok)]"
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{c.approved ? "Đã duyệt" : "Đánh dấu duyệt"}</span>
                  </button>
                </div>

                <div className="p-5 space-y-3">
                  <p className="text-xs leading-relaxed text-[var(--ink)]">{c.description}</p>
                  <div className="text-xs text-[var(--muted)]">
                    Góc máy cho phép: <strong className="text-[var(--ink)]">{c.allowedAngles.join(", ")}</strong>
                  </div>

                  {c.sheetUrl ? (
                    <div className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[#141820]">
                      <img
                        src={c.sheetUrl}
                        alt={`Bảng nhân vật ${c.displayName}`}
                        referrerPolicy="no-referrer"
                        className="w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--surface-subtle)] p-6 text-center text-xs text-[var(--muted)]">
                      <User className="h-7 w-7 opacity-50" />
                      <div className="mt-2 font-medium text-[var(--ink)]">
                        Chưa có ảnh bảng nhân vật trên máy này
                      </div>
                      <p className="mt-1 max-w-sm">
                        Chạy <code>pnpm studio:charsheet --character {c.id}</code> (hoặc <code>m3b-check.ps1</code>) để kết xuất bảng 10 góc mặt &amp; cảm xúc.
                      </p>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
