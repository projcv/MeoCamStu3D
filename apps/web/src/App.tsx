import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Film,
  Layers,
  PanelRight,
  PlusSquare,
  Settings,
  Users,
  X,
} from "lucide-react";
import {
  approveAllStills,
  approveStill,
  cancelProjectJob,
  createProject,
  deleteProject,
  duplicateProject,
  fetchChannels,
  fetchCharacters,
  fetchProject,
  fetchProjects,
  fetchSettings,
  fetchSkills,
  openProjectFolder,
  saveProjectScript,
  saveSettings,
  setCharacterApproval,
  startProjectJob,
} from "./api.ts";
import { CharactersScreen } from "./components/CharactersScreen.tsx";
import { NewVideoScreen } from "./components/NewVideoScreen.tsx";
import { PreviewPane } from "./components/PreviewPane.tsx";
import { RenderStep } from "./components/RenderStep.tsx";
import { ScriptStep } from "./components/ScriptStep.tsx";
import { SettingsScreen } from "./components/SettingsScreen.tsx";
import { ShotTimeline } from "./components/ShotTimeline.tsx";
import { SkillsScreen } from "./components/SkillsScreen.tsx";
import { StillsStep } from "./components/StillsStep.tsx";
import { VideosScreen } from "./components/VideosScreen.tsx";
import { buildPreviewTimeline, formatJobStateVi } from "./lib/timeline-preview.ts";
import type {
  ActiveJobSnapshot,
  ChannelSummary,
  CharacterItem,
  ProjectDetail,
  ProjectStep,
  ProjectSummaryItem,
  RailScreen,
  SkillSummary,
  StudioSettingsData,
  TimelineShot,
} from "./types.ts";

export function App() {
  const [rail, setRail] = useState<RailScreen>("videos");
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [step, setStep] = useState<ProjectStep>("script");

  const [projects, setProjects] = useState<ProjectSummaryItem[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [draftMd, setDraftMd] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [jumpToLine, setJumpToLine] = useState<number | null>(null);

  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [previewDrawerOpen, setPreviewDrawerOpen] = useState(false);

  const [activeJob, setActiveJob] = useState<ActiveJobSnapshot | null>(null);
  const [liveLogs, setLiveLogs] = useState<string[]>([]);

  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skillsError, setSkillsError] = useState<string | null>(null);

  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [characters, setCharacters] = useState<CharacterItem[]>([]);
  const [charactersLoading, setCharactersLoading] = useState(false);
  const [charactersError, setCharactersError] = useState<string | null>(null);

  const [settings, setSettings] = useState<StudioSettingsData | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Apply light/dark theme class to <html>
  const applyTheme = useCallback((theme: "light" | "dark") => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("meocam-theme", theme);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const reloadProjects = useCallback(async () => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const list = await fetchProjects();
      setProjects(list);
    } catch (err) {
      setProjectsError(err instanceof Error ? err.message : String(err));
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  const reloadSkillsAndChannels = useCallback(async () => {
    setSkillsLoading(true);
    setSkillsError(null);
    try {
      const [sk, ch] = await Promise.all([fetchSkills(), fetchChannels()]);
      setSkills(sk);
      setChannels(ch);
    } catch (err) {
      setSkillsError(err instanceof Error ? err.message : String(err));
    } finally {
      setSkillsLoading(false);
    }
  }, []);

  const reloadCharacters = useCallback(async () => {
    setCharactersLoading(true);
    setCharactersError(null);
    try {
      const chars = await fetchCharacters();
      setCharacters(chars);
    } catch (err) {
      setCharactersError(err instanceof Error ? err.message : String(err));
    } finally {
      setCharactersLoading(false);
    }
  }, []);

  // Initial bootstrap
  useEffect(() => {
    try {
      const cachedTheme = localStorage.getItem("meocam-theme");
      if (cachedTheme === "dark" || cachedTheme === "light") {
        applyTheme(cachedTheme);
      }
    } catch {
      // Ignore
    }

    void reloadProjects();
    void reloadSkillsAndChannels();
    void reloadCharacters();
    void fetchSettings()
      .then((s) => {
        setSettings(s);
        applyTheme(s.theme);
      })
      .catch(() => undefined);
  }, [applyTheme, reloadProjects, reloadSkillsAndChannels, reloadCharacters]);

  // Load selected project detail
  const loadProjectDetail = useCallback(async (slug: string, preserveDraft = false) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await fetchProject(slug);
      setDetail(data);
      if (!preserveDraft) {
        setDraftMd(data.sourceMd);
        setIsDirty(false);
      }
      setActiveJob(data.activeJob);
      setLiveLogs(data.logs);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSlug) {
      setDetail(null);
      setActiveJob(null);
      setLiveLogs([]);
      return;
    }
    setCurrentFrame(0);
    setIsPlaying(false);
    setSelectedShotId(null);
    void loadProjectDetail(activeSlug);
  }, [activeSlug, loadProjectDetail]);

  // Live SSE subscription while a project is open
  useEffect(() => {
    if (!activeSlug) return;
    const es = new EventSource(`/api/projects/${encodeURIComponent(activeSlug)}/events`);

    const onSnapshot = (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data) as { data: { activeJob: ActiveJobSnapshot | null } };
        if (parsed.data?.activeJob) {
          setActiveJob(parsed.data.activeJob);
          setLiveLogs(parsed.data.activeJob.logs ?? []);
        }
      } catch {
        // Ignore
      }
    };
    const onState = (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data) as { data: ActiveJobSnapshot };
        setActiveJob(parsed.data);
      } catch {
        // Ignore
      }
    };
    const onProgress = (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data) as { data: ActiveJobSnapshot };
        setActiveJob(parsed.data);
      } catch {
        // Ignore
      }
    };
    const onLog = (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data) as { data: { message: string; elapsedSec?: number } };
        if (parsed.data?.message) {
          setLiveLogs((prev) => [...prev.slice(-299), parsed.data.message]);
        }
        if (typeof parsed.data?.elapsedSec === "number") {
          setActiveJob((prev) => (prev ? { ...prev, elapsedSec: parsed.data.elapsedSec! } : prev));
        }
      } catch {
        // Ignore
      }
    };
    const onFinished = (label: string) => () => {
      setActiveJob(null);
      void loadProjectDetail(activeSlug, true);
      void reloadProjects();
      notify(label);
    };

    es.addEventListener("snapshot", onSnapshot as EventListener);
    es.addEventListener("state", onState as EventListener);
    es.addEventListener("progress", onProgress as EventListener);
    es.addEventListener("log", onLog as EventListener);
    es.addEventListener("done", onFinished("Đã hoàn tất xử lý.") as EventListener);
    es.addEventListener("cancelled", onFinished("Đã hủy gọn và lưu cache an toàn.") as EventListener);
    es.addEventListener("error", ((e: Event) => {
      const me = e as MessageEvent;
      if (typeof me.data === "string") {
        try {
          const parsed = JSON.parse(me.data) as { data?: { message?: string } };
          setActiveJob(null);
          void loadProjectDetail(activeSlug, true);
          notify(`Lỗi xử lý: ${parsed.data?.message ?? "Kiểm tra nhật ký"}`);
        } catch {
          // Connection hiccup; EventSource retries automatically
        }
      }
    }) as EventListener);

    return () => {
      es.close();
    };
  }, [activeSlug, loadProjectDetail, reloadProjects, notify]);

  // Save script handler (autosave & Ctrl/Cmd+S)
  const handleSaveScript = useCallback(async () => {
    if (!activeSlug || !detail || isSaving || !isDirty) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const updated = await saveProjectScript(activeSlug, draftMd, detail.job?.version);
      setDetail(updated);
      setIsDirty(false);
      void reloadProjects();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  }, [activeSlug, detail, draftMd, isSaving, isDirty, reloadProjects]);

  // Debounced autosave (1.2s after typing stops)
  useEffect(() => {
    if (!activeSlug || !isDirty || activeJob?.running) return;
    const timer = window.setTimeout(() => {
      void handleSaveScript();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [activeSlug, draftMd, isDirty, activeJob?.running, handleSaveScript]);

  const timeline = useMemo(() => (detail ? buildPreviewTimeline(detail) : null), [detail]);

  const handleStepShot = useCallback(
    (delta: number) => {
      if (!timeline || timeline.wordsJson.shots.length === 0) return;
      const shots = timeline.wordsJson.shots;
      const curIdx = shots.findIndex(
        (s) => currentFrame >= s.startFrame && currentFrame < s.endFrame,
      );
      const baseIdx = curIdx >= 0 ? curIdx : 0;
      const nextIdx = Math.min(shots.length - 1, Math.max(0, baseIdx + delta));
      const target = shots[nextIdx];
      if (target) {
        setSelectedShotId(target.id);
        setCurrentFrame(target.startFrame);
      }
    },
    [timeline, currentFrame],
  );

  const handleSelectTimelineShot = useCallback(
    (shot: TimelineShot) => {
      setSelectedShotId(shot.id);
      setCurrentFrame(shot.startFrame);
      // Sync script editor cursor to matching ## heading
      const mdLines = draftMd.split("\n");
      let headingIdx = 0;
      const targetNum = Number(shot.id.replace(/^s/, "")) || 1;
      for (let i = 0; i < mdLines.length; i += 1) {
        if (/^##\s+/.test(mdLines[i]?.trim() ?? "")) {
          headingIdx += 1;
          if (headingIdx === targetNum) {
            setJumpToLine(i + 1);
            break;
          }
        }
      }
    },
    [draftMd],
  );

  const triggerPrimaryAction = useCallback(async () => {
    if (!activeSlug || !detail) return;
    if (isDirty) {
      await handleSaveScript();
    }
    if (!detail.validation.ok) {
      notify("Kịch bản còn lỗi cú pháp. Hãy sửa lỗi trước khi chạy.");
      return;
    }
    try {
      if (step === "script") {
        const res = await startProjectJob(activeSlug, "voice", {});
        setActiveJob(res.job);
        setLiveLogs([]);
        notify("Đang tạo giọng đọc và căn từ...");
      } else if (step === "stills") {
        const anyStills = detail.stills.some((s) => s.exists);
        if (!anyStills) {
          const res = await startProjectJob(activeSlug, "stills", {});
          setActiveJob(res.job);
          setLiveLogs([]);
          notify("Đang chụp ảnh xem trước các phân cảnh...");
        } else {
          const updated = await approveAllStills(activeSlug);
          setDetail(updated);
          setStep("render");
          notify("Đã duyệt tất cả hình. Sẵn sàng xuất video MP4.");
        }
      } else {
        const res = await startProjectJob(activeSlug, "render", { resume: true });
        setActiveJob(res.job);
        setLiveLogs([]);
        notify("Đang xuất video MP4...");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }, [activeSlug, detail, isDirty, handleSaveScript, step, notify]);

  // Global Keyboard Shortcuts (Section 11.5)
  useEffect(() => {
    if (!activeSlug) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSaveScript();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (step === "script") {
          setStep("stills");
        } else if (step === "stills") {
          setStep("render");
        } else {
          void triggerPrimaryAction();
        }
        return;
      }
      if (isEditing) return;

      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "ArrowLeft" && e.shiftKey) {
        e.preventDefault();
        handleStepShot(-1);
      } else if (e.key === "ArrowRight" && e.shiftKey) {
        e.preventDefault();
        handleStepShot(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentFrame((f) => Math.max(0, f - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const maxF = Math.max(0, (timeline?.wordsJson.totalFrames ?? 1) - 1);
        setCurrentFrame((f) => Math.min(maxF, f + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSlug, handleSaveScript, handleStepShot, step, timeline, triggerPrimaryAction]);

  const handleOpenProject = (slug: string) => {
    setActiveSlug(slug);
    setRail("videos");
    setStep("script");
  };

  const handleCreateProject = async (sourceMdInput: string) => {
    const created = await createProject({ sourceMd: sourceMdInput });
    await reloadProjects();
    setActiveSlug(created.slug);
    setDetail(created);
    setDraftMd(created.sourceMd);
    setIsDirty(false);
    setRail("videos");
    setStep("script");
    notify(`Đã tạo dự án "${created.project?.title ?? created.slug}".`);
  };

  const handleCreateExample = async (skillId = "cartoon-3d") => {
    try {
      const created = await createProject({ fromExampleSkill: skillId });
      await reloadProjects();
      setActiveSlug(created.slug);
      setDetail(created);
      setDraftMd(created.sourceMd);
      setIsDirty(false);
      setRail("videos");
      setStep("script");
      notify("Đã tạo dự án mẫu 30 giây Méo Cam & Bạn Nhỏ.");
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDuplicate = async (slug: string) => {
    try {
      const created = await duplicateProject(slug);
      await reloadProjects();
      notify(`Đã nhân bản thành "${created.project?.title ?? created.slug}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenFolder = async (slug: string) => {
    try {
      const res = await openProjectFolder(slug);
      notify(res.openedInOs ? `Đã mở thư mục ${res.path}` : `Thư mục dự án: ${res.path}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (slug: string) => {
    await deleteProject(slug);
    if (activeSlug === slug) {
      setActiveSlug(null);
    }
    await reloadProjects();
    notify("Đã xóa dự án.");
  };

  const handleSaveSettings = async (patch: Partial<StudioSettingsData>) => {
    const updated = await saveSettings(patch);
    setSettings(updated);
    applyTheme(updated.theme);
  };

  const primaryButtonLabel =
    step === "script"
      ? "Tạo giọng đọc"
      : step === "stills"
        ? detail?.stills.some((s) => s.exists)
          ? "Duyệt hình"
          : "Tạo ảnh xem trước"
        : detail?.status.resumable
          ? "Chạy tiếp xuất video"
          : "Xuất video";

  const railItems: Array<{ id: RailScreen; label: string; icon: typeof Film }> = [
    { id: "videos", label: "Video", icon: Film },
    { id: "new", label: "Tạo mới", icon: PlusSquare },
    { id: "characters", label: "Nhân vật", icon: Users },
    { id: "skills", label: "Skill", icon: Layers },
    { id: "settings", label: "Cài đặt", icon: Settings },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg)] text-[var(--ink)]">
      {/* Left 64px Navigation Rail (Section 11.3) */}
      <nav
        aria-label="Điều hướng chính"
        className="flex w-16 shrink-0 flex-col items-center border-r border-[var(--border)] bg-[var(--surface)] py-3 gap-2"
      >
        <button
          type="button"
          onClick={() => {
            setActiveSlug(null);
            setRail("videos");
          }}
          title="Méo Cam Studio"
          className="mb-2 flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)]"
        >
          MC
        </button>

        {railItems.map((item) => {
          const Icon = item.icon;
          const isActive = rail === item.id && (item.id !== "videos" || !activeSlug || rail === "videos");
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id !== "videos") setActiveSlug(null);
                if (item.id === "videos" && activeSlug) setActiveSlug(null);
                setRail(item.id);
              }}
              aria-current={isActive ? "page" : undefined}
              className={`flex w-14 flex-col items-center justify-center gap-1 rounded-[8px] py-2 text-[10px] font-medium transition-colors ${
                isActive
                  ? "bg-[var(--accent)]/15 text-[var(--accent)]"
                  : "text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Region */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeSlug ? (
          detailLoading && !detail ? (
            <div className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
              Đang mở dự án...
            </div>
          ) : detailError && !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="text-sm font-semibold text-[var(--danger)]">
                Không thể mở dự án: {detailError}
              </div>
              <button
                type="button"
                onClick={() => setActiveSlug(null)}
                className="inline-flex h-9 items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-medium text-[var(--ink)]"
              >
                Quay lại danh sách video
              </button>
            </div>
          ) : detail ? (
            <div className="flex h-full flex-col overflow-hidden">
              {/* Bench Top Header + Step Bar + Single Primary CTA */}
              <div className="flex flex-1 min-h-0 overflow-hidden">
                {/* Left+Center column */}
                <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                  <header className="flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSlug(null);
                          void reloadProjects();
                        }}
                        title="Quay lại danh sách video"
                        aria-label="Quay lại danh sách video"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--muted)]"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="min-w-0">
                        <h1 className="truncate text-sm font-bold text-[var(--ink)]">
                          {detail.project?.title ?? detail.slug}
                        </h1>
                        <div className="truncate text-[11px] text-[var(--muted)]">
                          {detail.project?.skillId ?? "cartoon-3d"} · {formatJobStateVi(detail.status.state)}
                        </div>
                      </div>
                    </div>

                    {/* Step Bar */}
                    <div
                      role="tablist"
                      aria-label="Các bước dựng video"
                      className="flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1 shrink-0"
                    >
                      {(
                        [
                          ["script", "1. Kịch bản"],
                          ["stills", "2. Duyệt hình"],
                          ["render", "3. Xuất video"],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={step === id}
                          onClick={() => setStep(id)}
                          className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                            step === id
                              ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
                              : "text-[var(--muted)] hover:text-[var(--ink)]"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {/* Single Primary Action (+ mobile/narrow preview toggle) */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewDrawerOpen(true)}
                        title="Mở khung xem trước 9:16"
                        className="inline-flex xl:hidden h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-xs font-medium text-[var(--ink)] whitespace-nowrap"
                      >
                        <PanelRight className="h-4 w-4" />
                        <span>Xem trước</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(activeJob?.running)}
                        onClick={() => void triggerPrimaryAction()}
                        className="inline-flex h-9 items-center rounded-[6px] bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
                      >
                        {activeJob?.running ? "Đang xử lý..." : primaryButtonLabel}
                      </button>
                    </div>
                  </header>

                  {/* Active Workspace Step */}
                  <div className="min-h-0 flex-1 overflow-hidden">
                    {step === "script" && (
                      <ScriptStep
                        detail={detail}
                        draftMd={draftMd}
                        isDirty={isDirty}
                        isSaving={isSaving}
                        saveError={saveError}
                        jumpToLine={jumpToLine}
                        activeJobRunning={Boolean(activeJob?.running)}
                        onChangeDraft={(next) => {
                          setDraftMd(next);
                          setIsDirty(true);
                        }}
                        onSaveNow={() => void handleSaveScript()}
                        onRegenerateLine={(lineId) => {
                          void startProjectJob(activeSlug, "voice", {
                            regenerateLines: [lineId],
                          })
                            .then((res) => {
                              setActiveJob(res.job);
                              setLiveLogs([]);
                              notify(`Đang tạo lại giọng đọc riêng cho câu ${lineId}...`);
                            })
                            .catch((err) =>
                              notify(err instanceof Error ? err.message : String(err)),
                            );
                        }}
                        onNotify={notify}
                      />
                    )}

                    {step === "stills" && (
                      <StillsStep
                        detail={detail}
                        activeJobRunning={Boolean(activeJob?.running)}
                        onGenerateStills={() => {
                          void startProjectJob(activeSlug, "stills", {})
                            .then((res) => {
                              setActiveJob(res.job);
                              setLiveLogs([]);
                              notify("Đang chụp ảnh xem trước từng phân cảnh...");
                            })
                            .catch((err) =>
                              notify(err instanceof Error ? err.message : String(err)),
                            );
                        }}
                        onApproveStill={(shotId, status) => {
                          void approveStill(activeSlug, shotId, status)
                            .then((updated) => {
                              setDetail(updated);
                              notify(
                                status === "approved"
                                  ? `Đã duyệt cảnh ${shotId}.`
                                  : status === "flagged"
                                    ? `Đã gắn cờ cảnh ${shotId}.`
                                    : `Đã đặt lại trạng thái cảnh ${shotId}.`,
                              );
                            })
                            .catch((err) =>
                              notify(err instanceof Error ? err.message : String(err)),
                            );
                        }}
                        onApproveAll={() => {
                          void approveAllStills(activeSlug)
                            .then((updated) => {
                              setDetail(updated);
                              notify("Đã duyệt toàn bộ ảnh phân cảnh.");
                            })
                            .catch((err) =>
                              notify(err instanceof Error ? err.message : String(err)),
                            );
                        }}
                        onSelectShotId={(shotId) => {
                          const target = timeline?.wordsJson.shots.find((s) => s.id === shotId);
                          if (target) {
                            setSelectedShotId(shotId);
                            setCurrentFrame(target.startFrame);
                          }
                        }}
                      />
                    )}

                    {step === "render" && (
                      <RenderStep
                        detail={detail}
                        activeJob={activeJob}
                        liveLogs={liveLogs}
                        onStartRender={(resume) => {
                          void startProjectJob(activeSlug, "render", { resume })
                            .then((res) => {
                              setActiveJob(res.job);
                              setLiveLogs([]);
                              notify(resume ? "Đang chạy tiếp từ cache..." : "Đang xuất video MP4...");
                            })
                            .catch((err) =>
                              notify(err instanceof Error ? err.message : String(err)),
                            );
                        }}
                        onCancelJob={() => {
                          void cancelProjectJob(activeSlug)
                            .then((res) => notify(res.message))
                            .catch((err) =>
                              notify(err instanceof Error ? err.message : String(err)),
                            );
                        }}
                        onOpenFolder={() => void handleOpenFolder(activeSlug)}
                        onNotify={notify}
                      />
                    )}
                  </div>
                </div>

                {/* Desktop Right 9:16 Preview Pane (>= 1280px) */}
                <div className="hidden xl:block w-[336px] shrink-0">
                  <PreviewPane
                    detail={detail}
                    timeline={timeline}
                    currentFrame={currentFrame}
                    isPlaying={isPlaying}
                    onChangeFrame={setCurrentFrame}
                    onTogglePlay={() => setIsPlaying((p) => !p)}
                    onStepShot={handleStepShot}
                  />
                </div>
              </div>

              {/* Signature Bottom Shot Timeline */}
              <ShotTimeline
                detail={detail}
                timeline={timeline}
                currentFrame={currentFrame}
                selectedShotId={selectedShotId}
                onSelectShot={handleSelectTimelineShot}
              />

              {/* Responsive Preview Drawer (< 1280px, Section 11.5) */}
              {previewDrawerOpen && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Khung xem trước 9:16"
                  className="fixed inset-0 z-40 flex justify-end bg-black/50 xl:hidden"
                >
                  <div className="relative h-full w-[340px] max-w-[92vw] bg-[var(--surface)] shadow-xl">
                    <button
                      type="button"
                      onClick={() => setPreviewDrawerOpen(false)}
                      aria-label="Đóng khung xem trước"
                      className="absolute right-2 top-2 z-30 inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                    <PreviewPane
                      detail={detail}
                      timeline={timeline}
                      currentFrame={currentFrame}
                      isPlaying={isPlaying}
                      onChangeFrame={setCurrentFrame}
                      onTogglePlay={() => setIsPlaying((p) => !p)}
                      onStepShot={handleStepShot}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : null
        ) : rail === "videos" ? (
          <VideosScreen
            projects={projects}
            loading={projectsLoading}
            error={projectsError}
            onRetry={() => void reloadProjects()}
            onOpenProject={handleOpenProject}
            onGoNew={() => setRail("new")}
            onCreateExample={() => void handleCreateExample()}
            onDuplicate={(slug) => void handleDuplicate(slug)}
            onOpenFolder={(slug) => void handleOpenFolder(slug)}
            onDelete={handleDelete}
          />
        ) : rail === "new" ? (
          <NewVideoScreen
            skills={skills}
            channels={channels}
            defaultSkill={settings?.defaultSkill ?? "cartoon-3d"}
            defaultChannel={settings?.defaultChannel ?? "meo-cam"}
            hasGeminiKey={Boolean(settings?.hasGeminiKey)}
            geminiModelMain={settings?.geminiModelMain}
            onCreateProject={handleCreateProject}
            onCreateFromExample={handleCreateExample}
            onNotify={notify}
          />
        ) : rail === "characters" ? (
          <CharactersScreen
            characters={characters}
            loading={charactersLoading}
            error={charactersError}
            onRetry={() => void reloadCharacters()}
            onToggleApproval={async (id, approved) => {
              const next = await setCharacterApproval(id, approved);
              setCharacters(next);
              notify(approved ? "Đã đánh dấu duyệt tạo hình nhân vật." : "Đã bỏ dấu duyệt nhân vật.");
            }}
          />
        ) : rail === "skills" ? (
          <SkillsScreen
            skills={skills}
            loading={skillsLoading}
            error={skillsError}
            onRetry={() => void reloadSkillsAndChannels()}
            onRunExample={handleCreateExample}
          />
        ) : (
          <SettingsScreen
            settings={settings}
            skills={skills}
            channels={channels}
            onSaveSettings={handleSaveSettings}
            onNotify={notify}
          />
        )}
      </main>

      {/* Accessible toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 max-w-md rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-medium text-[var(--ink)] shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
