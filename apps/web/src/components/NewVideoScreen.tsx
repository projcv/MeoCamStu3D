import { useEffect, useState } from "react";
import { Check, Copy, FileUp, Loader2, Sparkles, Wand2 } from "lucide-react";
import {
  copyTextToClipboard,
  fetchGuide,
  generateFromIdea,
  validateDraft,
} from "../api.ts";
import type { ChannelSummary, SkillSummary, ValidationDiagnostic } from "../types.ts";

interface NewVideoScreenProps {
  skills: SkillSummary[];
  channels: ChannelSummary[];
  defaultSkill: string;
  defaultChannel: string;
  hasGeminiKey: boolean;
  geminiModelMain?: string | undefined;
  onCreateProject: (sourceMd: string) => Promise<void>;
  onCreateFromExample: (skillId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function NewVideoScreen({
  skills,
  channels,
  defaultSkill,
  defaultChannel,
  hasGeminiKey,
  geminiModelMain,
  onCreateProject,
  onCreateFromExample,
  onNotify,
}: NewVideoScreenProps) {
  const enabledSkills = skills.filter((s) => s.enabled);
  const [skillId, setSkillId] = useState(defaultSkill || enabledSkills[0]?.id || "cartoon-3d");
  const [channelId, setChannelId] = useState(defaultChannel || channels[0]?.id || "meo-cam");
  const [guideText, setGuideText] = useState("");
  const [guideLoading, setGuideLoading] = useState(false);
  const [guideCopied, setGuideCopied] = useState(false);
  const [showGuidePreview, setShowGuidePreview] = useState(false);

  const [sourceMd, setSourceMd] = useState("");
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<{
    ok: boolean;
    errors: ValidationDiagnostic[];
    warnings: ValidationDiagnostic[];
    stats: { lineCount: number; shotCount: number; wordCount: number; estimatedDurationSec: number };
    copyErrorsText: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [ideaInput, setIdeaInput] = useState("");
  const [generatingIdea, setGeneratingIdea] = useState(false);
  const [ideaError, setIdeaError] = useState<string | null>(null);
  const [ideaMeta, setIdeaMeta] = useState<{
    model: string;
    repairsUsed: number;
    cached: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setGuideLoading(true);
    void fetchGuide(skillId, channelId)
      .then((res) => {
        if (!cancelled) setGuideText(res.guide);
      })
      .catch(() => {
        if (!cancelled) setGuideText("");
      })
      .finally(() => {
        if (!cancelled) setGuideLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [skillId, channelId]);

  useEffect(() => {
    if (!sourceMd.trim()) {
      setValidation(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setValidating(true);
      void validateDraft(sourceMd)
        .then((res) => setValidation(res))
        .catch(() => setValidation(null))
        .finally(() => setValidating(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [sourceMd]);

  const handleCopyGuide = async () => {
    if (!guideText) return;
    const ok = await copyTextToClipboard(guideText);
    if (ok) {
      setGuideCopied(true);
      onNotify("Đã sao chép hướng dẫn. Dán vào ChatGPT, Claude hoặc Gemini web rồi thêm ý tưởng ở dòng cuối.");
      window.setTimeout(() => setGuideCopied(false), 2500);
    }
  };

  const handleCopyErrors = async () => {
    if (!validation?.copyErrorsText) return;
    const ok = await copyTextToClipboard(validation.copyErrorsText);
    if (ok) {
      onNotify("Đã sao chép danh sách lỗi để gửi lại cho chat AI sửa.");
    }
  };

  const handleFileDrop = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setSourceMd(text);
    onNotify(`Đã nạp file ${file.name}.`);
  };

  const handleCreate = async () => {
    if (!sourceMd.trim()) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateProject(sourceMd);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateFromIdea = async () => {
    const trimmed = ideaInput.trim();
    if (!trimmed || generatingIdea) return;
    setGeneratingIdea(true);
    setIdeaError(null);
    try {
      const res = await generateFromIdea({
        idea: trimmed,
        skillId,
        channelId,
        useCache: true,
        createProject: false,
      });
      setSourceMd(res.sourceMd);
      setIdeaMeta({
        model: res.model,
        repairsUsed: res.repairsUsed,
        cached: res.cached,
      });
      onNotify(
        res.cached
          ? "Đã nạp kịch bản hợp lệ từ bộ nhớ đệm Gemini."
          : `Gemini đã tạo xong kịch bản hợp lệ (${res.repairsUsed} vòng sửa lỗi).`,
      );
    } catch (err) {
      setIdeaError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingIdea(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink)]">
            Tạo video mới
          </h1>
          <div className="mt-0.5 text-xs text-[var(--muted)]">
            Hoạt động không cần API key · sao chép hướng dẫn cho chat AI ngoài rồi dán file video.md vào đây
          </div>
        </div>
        <button
          type="button"
          disabled={submitting || !sourceMd.trim()}
          onClick={() => void handleCreate()}
          className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <span>{submitting ? "Đang tạo..." : "Mở trong bàn dựng"}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          {/* Step 1 & 2: Skill/Channel + Copy Guide */}
          <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Bước 1. Chọn phong cách &amp; sao chép hướng dẫn viết kịch bản
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Hướng dẫn luôn tự động cập nhật theo danh mục bối cảnh, góc máy và nhân vật mới nhất.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onCreateFromExample(skillId)}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Dùng ví dụ mẫu 30 giây</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--ink)]">Skill dựng hình</span>
                <select
                  value={skillId}
                  onChange={(e) => setSkillId(e.target.value)}
                  className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs text-[var(--ink)]"
                >
                  {enabledSkills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id} v{s.version})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--ink)]">Kênh phát hành</span>
                <select
                  value={channelId}
                  onChange={(e) => setChannelId(e.target.value)}
                  className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs text-[var(--ink)]"
                >
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.aspect})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={guideLoading || !guideText}
                onClick={() => void handleCopyGuide()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--accent)] bg-[var(--accent)]/12 px-4 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--accent)]/20 disabled:opacity-50 whitespace-nowrap"
              >
                {guideCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{guideCopied ? "Đã sao chép hướng dẫn" : "Sao chép hướng dẫn"}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuidePreview((v) => !v)}
                className="inline-flex h-9 items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] whitespace-nowrap"
              >
                {showGuidePreview ? "Ẩn nội dung hướng dẫn" : "Xem trước hướng dẫn"}
              </button>
            </div>

            {showGuidePreview && (
              <pre className="max-h-60 overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 font-mono-code text-[11px] whitespace-pre-wrap text-[var(--ink)]">
                {guideLoading ? "Đang tạo hướng dẫn..." : guideText}
              </pre>
            )}
          </section>

          {/* Optional M7 Gemini Mode: 1-line idea to validated video.md (server-side key only) */}
          <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Tùy chọn: Tạo kịch bản từ 1 dòng ý tưởng (Gemini)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  {hasGeminiKey
                    ? `Model máy chủ: ${geminiModelMain ?? "gemini-helium"} · tự kiểm định theo danh mục skill (tối đa 2 vòng sửa) và lưu cache theo ý tưởng.`
                    : "Chưa bật trên máy chủ — chế độ sao chép hướng dẫn phía trên vẫn hoạt động đầy đủ không cần API key."}
                </p>
              </div>
              {ideaMeta && (
                <div className="font-mono-code text-[11px] text-[var(--ok)]">
                  {ideaMeta.model} · sửa {ideaMeta.repairsUsed}/2
                  {ideaMeta.cached ? " · từ cache" : ""}
                </div>
              )}
            </div>

            {hasGeminiKey && (
              <div className="space-y-2.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={ideaInput}
                    onChange={(e) => setIdeaInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && ideaInput.trim() && !generatingIdea) {
                        e.preventDefault();
                        void handleGenerateFromIdea();
                      }
                    }}
                    maxLength={1000}
                    placeholder="Ví dụ: Vì sao mèo hay ngủ ban ngày rồi chạy rầm rầm lúc nửa đêm?"
                    aria-label="Ý tưởng video cho Gemini"
                    className="h-9 flex-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                  <button
                    type="button"
                    disabled={generatingIdea || !ideaInput.trim()}
                    onClick={() => void handleGenerateFromIdea()}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap"
                  >
                    {generatingIdea ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    <span>{generatingIdea ? "Gemini đang viết..." : "Tạo kịch bản từ ý tưởng"}</span>
                  </button>
                </div>

                {ideaError && (
                  <div className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
                    {ideaError}
                  </div>
                )}

                <div className="text-[11px] text-[var(--muted)]">
                  Lưu ý: nội dung gửi qua gói miễn phí có thể được dùng để cải thiện dịch vụ — không nhập dữ liệu riêng tư.
                </div>
              </div>
            )}
          </section>

          {/* Step 3: Paste or drop video.md */}
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFileDrop(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-[10px] border bg-[var(--surface)] p-5 space-y-3 transition-colors ${
              dragActive ? "border-[var(--accent)] bg-[var(--accent)]/5" : "border-[var(--border)]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Bước 2. Dán hoặc kéo thả file <code>video.md</code>
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Hệ thống tự động kiểm tra ngay từng dòng, bỏ qua dấu ngoặc code thừa và gợi ý ID gần nhất.
                </p>
              </div>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]">
                <FileUp className="h-3.5 w-3.5" />
                <span>Chọn file .md</span>
                <input
                  type="file"
                  accept=".md,.txt,text/markdown,text/plain"
                  className="hidden"
                  onChange={(e) => void handleFileDrop(e.target.files?.[0])}
                />
              </label>
            </div>

            <textarea
              value={sourceMd}
              onChange={(e) => setSourceMd(e.target.value)}
              rows={13}
              spellCheck={false}
              placeholder="Dán toàn bộ nội dung file video.md tại đây..."
              aria-label="Nội dung file video.md"
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 font-mono-code text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--muted)]"
            />

            {submitError && (
              <div className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
                {submitError}
              </div>
            )}

            {validating && (
              <div className="text-xs text-[var(--muted)]">Đang kiểm tra cú pháp video.md...</div>
            )}

            {validation && !validating && (
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        validation.ok
                          ? "font-semibold text-[var(--ok)]"
                          : "font-semibold text-[var(--danger)]"
                      }
                    >
                      {validation.ok
                        ? "Hợp lệ — sẵn sàng dựng video"
                        : `Có ${validation.errors.length} lỗi cần sửa`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--muted)] tabular-nums">
                      {validation.stats.shotCount} cảnh · {validation.stats.lineCount} câu thoại · ~
                      {validation.stats.estimatedDurationSec}s
                    </span>
                  </div>

                  {validation.errors.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleCopyErrors()}
                      className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--danger)]/50 bg-[var(--danger)]/10 px-2.5 text-xs font-medium text-[var(--danger)]"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Sao chép lỗi cho AI sửa</span>
                    </button>
                  )}
                </div>

                {validation.errors.length > 0 && (
                  <ul className="space-y-1 text-xs text-[var(--danger)]">
                    {validation.errors.map((err, i) => (
                      <li key={i}>
                        <span className="font-mono-code font-semibold">Dòng {err.line}:</span>{" "}
                        {err.message}
                        {err.suggestion ? ` (gợi ý: ${err.suggestion})` : ""}
                      </li>
                    ))}
                  </ul>
                )}

                {validation.warnings.length > 0 && (
                  <ul className="space-y-1 text-xs text-[var(--warn)]">
                    {validation.warnings.map((w, i) => (
                      <li key={i}>
                        <span className="font-mono-code font-semibold">Cảnh báo dòng {w.line}:</span>{" "}
                        {w.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
