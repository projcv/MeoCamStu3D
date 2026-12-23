import { useState } from "react";
import { Check, Moon, ShieldCheck, Sun } from "lucide-react";
import { runSystemCheck } from "../api.ts";
import type {
  ChannelSummary,
  DoctorReportData,
  SkillSummary,
  StudioSettingsData,
} from "../types.ts";

interface SettingsScreenProps {
  settings: StudioSettingsData | null;
  skills: SkillSummary[];
  channels: ChannelSummary[];
  onSaveSettings: (patch: Partial<StudioSettingsData>) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function SettingsScreen({
  settings,
  skills,
  channels,
  onSaveSettings,
  onNotify,
}: SettingsScreenProps) {
  const [defaultVoice, setDefaultVoice] = useState(settings?.defaultVoice ?? "");
  const [chunkSize, setChunkSize] = useState(settings?.chunkSize ?? 300);
  const [useFakeAudio, setUseFakeAudio] = useState(settings?.useFakeAudio ?? false);
  const [saving, setSaving] = useState(false);

  const [checking, setChecking] = useState(false);
  const [doctorReport, setDoctorReport] = useState<DoctorReportData | null>(null);
  const [doctorError, setDoctorError] = useState<string | null>(null);

  if (!settings) {
    return (
      <div className="p-6 text-xs text-[var(--muted)]">Đang tải cài đặt...</div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        defaultVoice,
        chunkSize,
        useFakeAudio,
      });
      onNotify("Đã lưu cài đặt thành công.");
    } finally {
      setSaving(false);
    }
  };

  const handleRunDoctor = async () => {
    setChecking(true);
    setDoctorError(null);
    try {
      const report = await runSystemCheck();
      setDoctorReport(report);
    } catch (err) {
      setDoctorError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink)]">
            Cài đặt &amp; kiểm tra hệ thống
          </h1>
          <div className="mt-0.5 text-xs text-[var(--muted)]">
            Tùy chỉnh giao diện, giọng đọc mặc định, thư mục dự án và kiểm tra công cụ cục bộ
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex h-10 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
        >
          <Check className="h-4 w-4" />
          <span>{saving ? "Đang lưu..." : "Lưu cài đặt"}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-6">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Appearance & Defaults */}
          <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Giao diện &amp; cấu hình mặc định
            </h2>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div>
                <div className="text-xs font-medium text-[var(--ink)]">Chế độ màu</div>
                <div className="text-[11px] text-[var(--muted)]">
                  Chuyển nhanh giữa nền sáng và nền tối cho bàn dựng
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
                <button
                  type="button"
                  onClick={() => void onSaveSettings({ theme: "light" })}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-[5px] px-3 text-xs font-medium whitespace-nowrap ${
                    settings.theme === "light"
                      ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Sáng</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSaveSettings({ theme: "dark" })}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-[5px] px-3 text-xs font-medium whitespace-nowrap ${
                    settings.theme === "dark"
                      ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Tối</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--ink)]">
                  Giọng đọc VieNeu mặc định (tùy chọn)
                </span>
                <input
                  type="text"
                  value={defaultVoice}
                  onChange={(e) => setDefaultVoice(e.target.value)}
                  placeholder="Để trống để dùng giọng trong video.md"
                  className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs text-[var(--ink)]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--ink)]">
                  Số khung hình mỗi chunk (mặc định 300)
                </span>
                <input
                  type="number"
                  min={30}
                  max={1200}
                  step={30}
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Math.max(30, Number(e.target.value) || 300))}
                  className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 font-mono-code text-xs text-[var(--ink)]"
                />
              </label>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[var(--ink)]">
              <input
                type="checkbox"
                checked={useFakeAudio}
                onChange={(e) => setUseFakeAudio(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                Chế độ âm thanh mô phỏng (dùng khi kiểm thử nhanh không bật worker VieNeu / faster-whisper)
              </span>
            </label>
          </section>

          {/* Folders & Optional Gemini Key Status */}
          <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Thư mục cục bộ &amp; khóa Gemini (tùy chọn)
            </h2>
            <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
              <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                <div className="text-[var(--muted)]">Thư mục lưu dự án</div>
                <div className="mt-1 font-mono-code text-[var(--ink)] break-all">
                  {settings.projectsRoot}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                <div className="text-[var(--muted)]">
                  Chế độ Gemini (tùy chọn, chạy hoàn toàn ở máy chủ)
                </div>
                <div className="mt-1 font-medium text-[var(--ink)]">
                  {settings.hasGeminiKey
                    ? `Đã kích hoạt · Model: ${settings.geminiModelMain ?? "gemini-helium"}`
                    : "Chưa kích hoạt — Studio vẫn chạy đầy đủ không cần API key"}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-[var(--muted)]">
              Skill đã nạp: {skills.filter((s) => s.enabled).length} · Kênh đã nạp: {channels.length}
            </div>
          </section>

          {/* System Check (studio:doctor) */}
          <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Kiểm tra hệ thống (studio:doctor)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Kiểm tra CPU, RAM, dung lượng đĩa, FFmpeg, Playwright Chromium, VieNeu-TTS và faster-whisper.
                </p>
              </div>
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleRunDoctor()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{checking ? "Đang kiểm tra..." : "Chạy kiểm tra hệ thống"}</span>
              </button>
            </div>

            {doctorError && (
              <div className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger)]/10 p-3 text-xs text-[var(--danger)]">
                Lỗi kiểm tra hệ thống: {doctorError}
              </div>
            )}

            {doctorReport && (
              <div className="space-y-2">
                <div className="text-xs text-[var(--muted)] font-mono-code">
                  Kết quả: PASS {doctorReport.summary.pass} · WARN {doctorReport.summary.warn} · FAIL{" "}
                  {doctorReport.summary.fail}
                </div>
                <div className="divide-y divide-[var(--border)] rounded-[8px] border border-[var(--border)]">
                  {doctorReport.checks.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-[var(--ink)]">{c.label}</span>
                        <span className="ml-2 text-[var(--muted)]">{c.detail}</span>
                        {c.fix && (
                          <div className="mt-0.5 font-mono-code text-[11px] text-[var(--warn)]">
                            Gợi ý: {c.fix}
                          </div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 font-mono-code font-semibold ${
                          c.status === "PASS"
                            ? "text-[var(--ok)]"
                            : c.status === "WARN"
                              ? "text-[var(--warn)]"
                              : "text-[var(--danger)]"
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
