import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  Save,
  Volume2,
} from "lucide-react";
import { copyTextToClipboard } from "../api.ts";
import type { ProjectDetail, SkillCatalog } from "../types.ts";

interface ScriptStepProps {
  detail: ProjectDetail;
  draftMd: string;
  isDirty: boolean;
  isSaving: boolean;
  saveError: string | null;
  jumpToLine: number | null;
  activeJobRunning: boolean;
  onChangeDraft: (next: string) => void;
  onSaveNow: () => void;
  onRegenerateLine: (lineId: string) => void;
  onNotify: (msg: string) => void;
}

interface AutocompleteSuggestion {
  value: string;
  description: string;
  replaceLen: number;
}

function getAutocompleteSuggestions(
  text: string,
  cursorPos: number,
  catalog: SkillCatalog | null,
): AutocompleteSuggestion[] {
  if (!catalog) return [];
  const before = text.slice(0, cursorPos);
  const lineStart = before.lastIndexOf("\n") + 1;
  const currentLine = before.slice(lineStart);

  const matchPrefix = (record: Record<string, string>, typed: string): AutocompleteSuggestion[] => {
    const q = typed.trim().toLowerCase();
    return Object.entries(record)
      .filter(([id]) => id.toLowerCase().startsWith(q))
      .map(([id, desc]) => ({ value: id, description: desc, replaceLen: typed.length }));
  };

  // Inline tags: {sfx: ..., {emotion: ..., {action: ...
  const tagMatch = /\{(sfx|emotion|action):\s*([a-z0-9_.-]*)$/i.exec(currentLine);
  if (tagMatch) {
    const kind = tagMatch[1]!.toLowerCase();
    const typed = tagMatch[2] ?? "";
    if (kind === "sfx") return matchPrefix(catalog.sfx, typed);
    if (kind === "emotion") return matchPrefix(catalog.emotions, typed);
    if (kind === "action") return matchPrefix(catalog.actions, typed);
  }

  // Directives: scene:, camera:
  const sceneMatch = /^scene:\s*([a-z0-9_-]*)$/i.exec(currentLine);
  if (sceneMatch) return matchPrefix(catalog.scenes, sceneMatch[1] ?? "");

  const camMatch = /^camera:\s*([a-z0-9_-]*)$/i.exec(currentLine);
  if (camMatch) return matchPrefix(catalog.cameras, camMatch[1] ?? "");

  // Actor directive: actor: id | slot | action | emotion
  const actorMatch = /^actor:\s*(.*)$/i.exec(currentLine);
  if (actorMatch) {
    const parts = (actorMatch[1] ?? "").split("|");
    const lastPart = parts[parts.length - 1] ?? "";
    const typed = lastPart.trimStart();
    if (parts.length === 1) return matchPrefix(catalog.actors, typed);
    if (parts.length === 2) return matchPrefix(catalog.slots, typed);
    if (parts.length === 3) return matchPrefix(catalog.actions, typed);
    if (parts.length === 4) return matchPrefix(catalog.emotions, typed);
  }

  return [];
}

export function ScriptStep({
  detail,
  draftMd,
  isDirty,
  isSaving,
  saveError,
  jumpToLine,
  activeJobRunning,
  onChangeDraft,
  onSaveNow,
  onRegenerateLine,
  onNotify,
}: ScriptStepProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [cursorPos, setCursorPos] = useState(0);
  const [selectedSugIdx, setSelectedSugIdx] = useState(0);
  const [copiedErrors, setCopiedErrors] = useState(false);

  const lines = useMemo(() => draftMd.split("\n"), [draftMd]);
  const errorLineSet = useMemo(
    () => new Set(detail.validation.errors.map((e) => e.line)),
    [detail.validation.errors],
  );
  const warnLineSet = useMemo(
    () => new Set(detail.validation.warnings.map((w) => w.line)),
    [detail.validation.warnings],
  );

  const suggestions = useMemo(
    () => getAutocompleteSuggestions(draftMd, cursorPos, detail.catalog),
    [draftMd, cursorPos, detail.catalog],
  );

  useEffect(() => {
    setSelectedSugIdx(0);
  }, [suggestions.length]);

  useEffect(() => {
    if (!jumpToLine || !textareaRef.current) return;
    const allLines = draftMd.split("\n");
    const idx = Math.max(0, Math.min(allLines.length - 1, jumpToLine - 1));
    let offset = 0;
    for (let i = 0; i < idx; i += 1) {
      offset += (allLines[i]?.length ?? 0) + 1;
    }
    const ta = textareaRef.current;
    ta.focus();
    ta.setSelectionRange(offset, offset + (allLines[idx]?.length ?? 0));
    const approxScroll = Math.max(0, (idx - 3) * 21);
    ta.scrollTop = approxScroll;
    if (gutterRef.current) gutterRef.current.scrollTop = approxScroll;
  }, [jumpToLine]);

  const applySuggestion = (sug: AutocompleteSuggestion) => {
    const start = Math.max(0, cursorPos - sug.replaceLen);
    const next = `${draftMd.slice(0, start)}${sug.value}${draftMd.slice(cursorPos)}`;
    const nextCursor = start + sug.value.length;
    onChangeDraft(next);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        setCursorPos(nextCursor);
      }
    });
  };

  const handleCopyErrors = async () => {
    const ok = await copyTextToClipboard(detail.validation.copyErrorsText);
    if (ok) {
      setCopiedErrors(true);
      onNotify("Đã sao chép danh sách lỗi để dán cho AI sửa.");
      window.setTimeout(() => setCopiedErrors(false), 2000);
    }
  };

  const scriptLines = detail.script?.lines ?? [];
  const voicesMap = detail.project?.voices ?? detail.channelVoices;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Editor status strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2">
        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <span className="font-semibold text-[var(--ink)]">Kịch bản source.md</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{detail.validation.stats.shotCount} cảnh</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{detail.validation.stats.lineCount} câu thoại</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">~{detail.validation.stats.estimatedDurationSec}s</span>
          <span aria-hidden="true">·</span>
          <span
            className={
              isSaving
                ? "text-[var(--muted)]"
                : isDirty
                  ? "text-[var(--warn)] font-medium"
                  : "text-[var(--ok)] font-medium"
            }
          >
            {isSaving ? "Đang lưu..." : isDirty ? "Chưa lưu" : "Đã lưu tự động"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {detail.validation.errors.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyErrors()}
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--danger)]/50 bg-[var(--danger)]/10 px-3 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger)]/15 whitespace-nowrap"
            >
              {copiedErrors ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedErrors ? "Đã sao chép lỗi" : "Sao chép lỗi"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSaveNow}
            disabled={isSaving || !isDirty}
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--muted)] disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu (Ctrl+S)</span>
          </button>
        </div>
      </div>

      {/* Outdated steps / save error notices */}
      {saveError && (
        <div className="border-b border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-2 text-xs text-[var(--danger)]">
          Không thể lưu kịch bản: {saveError}
        </div>
      )}

      {detail.outdatedSteps.length > 0 && (
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--warn)]/10 px-4 py-2 text-xs text-[var(--ink)]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warn)]" />
          <span>
            Kịch bản đã thay đổi sau khi xử lý trước đó. Các bước cần chạy lại:{" "}
            <strong>{detail.outdatedSteps.join(", ")}</strong>.
          </span>
        </div>
      )}

      {detail.status.skillVersionWarning && (
        <div className="border-b border-[var(--border)] bg-[var(--warn)]/10 px-4 py-2 text-xs text-[var(--ink)]">
          Cảnh báo phiên bản skill: {detail.status.skillVersionWarning}
        </div>
      )}

      {/* Main split: code editor (top) + diagnostics & per-line voice table (bottom) */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Code editor with line gutter & autocomplete */}
        <div className="relative flex min-h-[240px] flex-1 overflow-hidden border-b border-[var(--border)] bg-[var(--surface)]">
          <div
            ref={gutterRef}
            aria-hidden="true"
            className="w-12 shrink-0 select-none overflow-hidden border-r border-[var(--border)] bg-[var(--surface-subtle)] py-3 pr-2 text-right font-mono-code text-xs leading-[21px] text-[var(--muted)]"
          >
            {lines.map((_, idx) => {
              const ln = idx + 1;
              const hasErr = errorLineSet.has(ln);
              const hasWarn = !hasErr && warnLineSet.has(ln);
              return (
                <div
                  key={ln}
                  className={
                    hasErr
                      ? "font-bold text-[var(--danger)]"
                      : hasWarn
                        ? "font-semibold text-[var(--warn)]"
                        : ""
                  }
                >
                  {ln}
                </div>
              );
            })}
          </div>

          <textarea
            ref={textareaRef}
            aria-label="Trình soạn kịch bản video.md"
            value={draftMd}
            spellCheck={false}
            onChange={(e) => {
              onChangeDraft(e.target.value);
              setCursorPos(e.target.selectionStart ?? 0);
            }}
            onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? 0)}
            onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? 0)}
            onScroll={(e) => {
              if (gutterRef.current) {
                gutterRef.current.scrollTop = e.currentTarget.scrollTop;
              }
            }}
            onKeyDown={(e) => {
              if (suggestions.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSelectedSugIdx((i) => (i + 1) % suggestions.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSelectedSugIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
                  return;
                }
                if (e.key === "Tab" || (e.key === "Enter" && !e.ctrlKey && !e.metaKey)) {
                  e.preventDefault();
                  const chosen = suggestions[selectedSugIdx];
                  if (chosen) applySuggestion(chosen);
                  return;
                }
              }
            }}
            className="flex-1 resize-none border-0 bg-transparent p-3 font-mono-code text-[13px] leading-[21px] text-[var(--ink)] outline-none"
          />

          {/* Live ID autocomplete popover */}
          {suggestions.length > 0 && (
            <div
              role="listbox"
              aria-label="Gợi ý ID hợp lệ"
              className="absolute right-4 bottom-3 z-20 max-h-48 w-72 overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg"
            >
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted)]">
                Gợi ý ID hợp lệ (Tab / Enter để chọn)
              </div>
              {suggestions.map((sug, idx) => (
                <button
                  key={sug.value}
                  type="button"
                  role="option"
                  aria-selected={idx === selectedSugIdx}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySuggestion(sug);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-1.5 text-left text-xs ${
                    idx === selectedSugIdx
                      ? "bg-[var(--accent)] text-[var(--accent-ink)] font-semibold"
                      : "text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <span className="font-mono-code">{sug.value}</span>
                  <span className="truncate text-[11px] opacity-80">{sug.description}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Bottom half: Diagnostics + Dialogue Lines & Voice playback */}
        <div className="max-h-[42%] overflow-y-auto bg-[var(--bg)] p-3 space-y-3">
          {/* Validation Errors & Warnings */}
          {(detail.validation.errors.length > 0 || detail.validation.warnings.length > 0) && (
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>
                  Kiểm tra cú pháp · {detail.validation.errors.length} lỗi ·{" "}
                  {detail.validation.warnings.length} cảnh báo
                </span>
              </div>
              <div className="space-y-1">
                {detail.validation.errors.map((err, i) => (
                  <button
                    key={`e-${i}`}
                    type="button"
                    onClick={() => {
                      const allLines = draftMd.split("\n");
                      const idx = Math.max(0, Math.min(allLines.length - 1, err.line - 1));
                      let offset = 0;
                      for (let k = 0; k < idx; k += 1) offset += (allLines[k]?.length ?? 0) + 1;
                      if (textareaRef.current) {
                        textareaRef.current.focus();
                        textareaRef.current.setSelectionRange(offset, offset + (allLines[idx]?.length ?? 0));
                      }
                    }}
                    className="flex w-full items-baseline gap-2 rounded-[6px] px-2 py-1 text-left text-xs text-[var(--danger)] hover:bg-[var(--danger)]/10"
                  >
                    <span className="shrink-0 font-mono-code font-semibold">Dòng {err.line}</span>
                    <span className="flex-1">
                      {err.message}
                      {err.suggestion ? ` (gợi ý: ${err.suggestion})` : ""}
                    </span>
                  </button>
                ))}
                {detail.validation.warnings.map((w, i) => (
                  <div
                    key={`w-${i}`}
                    className="flex items-baseline gap-2 px-2 py-1 text-xs text-[var(--warn)]"
                  >
                    <span className="shrink-0 font-mono-code font-semibold">Dòng {w.line}</span>
                    <span>{w.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Per-line voice inspection, play & regenerate */}
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
              <span className="text-xs font-semibold text-[var(--ink)]">
                Lời thoại & giọng đọc từng câu ({scriptLines.length})
              </span>
              {detail.voWavUrl && (
                <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                  <span>Nghe toàn bộ:</span>
                  <audio controls src={detail.voWavUrl} className="h-7 max-w-[200px]" />
                </div>
              )}
            </div>

            {scriptLines.length === 0 ? (
              <div className="p-4 text-center text-xs text-[var(--muted)]">
                Chưa có dòng thoại nào. Thêm dòng bắt đầu bằng <code>&gt; meo: ...</code> trong kịch bản.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {scriptLines.map((line) => {
                  const wavUrl = detail.lineAudioUrls[line.id];
                  const aligned = detail.words?.lines.find((l) => l.lineId === line.id);
                  const voiceId = voicesMap[line.speaker] ?? "Mặc định";

                  return (
                    <div
                      key={line.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
                          <span className="font-mono-code font-semibold text-[var(--ink)]">
                            {line.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{line.speaker}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[160px]">{voiceId}</span>
                          {aligned && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-code">{aligned.durationSec.toFixed(2)}s</span>
                            </>
                          )}
                          {aligned?.lowConfidence && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-[var(--warn)]">
                                Khớp từ thấp ({Math.round(aligned.matchRatio * 100)}%)
                              </span>
                            </>
                          )}
                        </div>
                        <div className="mt-0.5 text-[var(--ink)]">{line.text}</div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {wavUrl ? (
                          <audio
                            controls
                            src={wavUrl}
                            aria-label={`Nghe câu ${line.id}`}
                            className="h-7 w-40"
                          />
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Chưa tạo tiếng</span>
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={activeJobRunning || !detail.validation.ok}
                          onClick={() => onRegenerateLine(line.id)}
                          title="Tạo lại giọng đọc riêng câu này (giữ cache các câu khác)"
                          className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Tạo lại</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
