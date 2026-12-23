import { Play, RefreshCw } from "lucide-react";
import type { SkillSummary } from "../types.ts";

interface SkillsScreenProps {
  skills: SkillSummary[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onRunExample: (skillId: string) => Promise<void>;
}

export function SkillsScreen({
  skills,
  loading,
  error,
  onRetry,
  onRunExample,
}: SkillsScreenProps) {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink)]">
            Skill đã cài đặt
          </h1>
          <div className="mt-0.5 text-xs text-[var(--muted)]">
            Mỗi skill đóng gói riêng bối cảnh, góc máy, nhân vật và động cơ dựng hình
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Quét lại thư mục skills</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-6">
        {loading ? (
          <div className="h-44 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
        ) : error ? (
          <div className="rounded-[10px] border border-[var(--danger)]/40 bg-[var(--surface)] p-5 text-xs text-[var(--danger)]">
            {error}
          </div>
        ) : skills.length === 0 ? (
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--muted)]">
            Không tìm thấy skill nào trong thư mục <code>skills/</code>.
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-4">
            {skills.map((skill) => (
              <article
                key={skill.id}
                className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink)]">
                      {skill.name}
                    </h2>
                    <div className="mt-0.5 text-xs text-[var(--muted)] font-mono-code">
                      {skill.id} · v{skill.version} · engine: {skill.engine} ·{" "}
                      <span className={skill.enabled ? "text-[var(--ok)] font-semibold" : "text-[var(--danger)] font-semibold"}>
                        {skill.enabled ? "Sẵn sàng" : "Bị vô hiệu hóa"}
                      </span>
                    </div>
                  </div>

                  {skill.enabled && skill.hasExample && (
                    <button
                      type="button"
                      onClick={() => void onRunExample(skill.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Mở dự án mẫu</span>
                    </button>
                  )}
                </div>

                {!skill.enabled && skill.reason && (
                  <div className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger)]/10 p-3 text-xs text-[var(--danger)]">
                    Lý do vô hiệu hóa: {skill.reason}
                  </div>
                )}

                {skill.enabled && skill.catalog && (
                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs sm:grid-cols-4">
                    <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                      <div className="text-[var(--muted)]">Bối cảnh</div>
                      <div className="mt-0.5 font-mono-code font-semibold text-[var(--ink)]">
                        {Object.keys(skill.catalog.scenes).join(", ")}
                      </div>
                    </div>
                    <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                      <div className="text-[var(--muted)]">Góc máy</div>
                      <div className="mt-0.5 font-mono-code font-semibold text-[var(--ink)]">
                        {Object.keys(skill.catalog.cameras).join(", ")}
                      </div>
                    </div>
                    <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                      <div className="text-[var(--muted)]">Nhân vật</div>
                      <div className="mt-0.5 font-mono-code font-semibold text-[var(--ink)]">
                        {Object.keys(skill.catalog.actors).join(", ")}
                      </div>
                    </div>
                    <div className="rounded-[6px] border border-[var(--border)] p-2.5">
                      <div className="text-[var(--muted)]">Thời lượng chuẩn</div>
                      <div className="mt-0.5 font-mono-code font-semibold text-[var(--ink)]">
                        {skill.duration ? `${skill.duration.min}–${skill.duration.max}s` : "—"}
                      </div>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
