import type {
  ActiveJobSnapshot,
  ChannelSummary,
  CharacterItem,
  DoctorReportData,
  GeminiGenerateResponse,
  ProjectDetail,
  ProjectSummaryItem,
  SkillSummary,
  StudioSettingsData,
  ValidationDiagnostic,
} from "./types.ts";

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
    const baseMsg =
      obj && typeof obj["error"] === "string"
        ? obj["error"]
        : `Lỗi máy chủ (${res.status})`;
    const hint = obj && typeof obj["hint"] === "string" && obj["hint"].trim() ? ` ${obj["hint"].trim()}` : "";
    throw new Error(`${baseMsg}${hint}`);
  }
  return data as T;
}

export async function fetchProjects(): Promise<ProjectSummaryItem[]> {
  const data = await apiJson<{ projects: ProjectSummaryItem[] }>("/api/projects");
  return data.projects;
}

export async function fetchProject(slug: string): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(`/api/projects/${encodeURIComponent(slug)}`);
}

export async function createProject(payload: {
  sourceMd?: string;
  title?: string;
  fromExampleSkill?: string;
}): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>("/api/projects", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function saveProjectScript(
  slug: string,
  sourceMd: string,
  expectedVersion?: number,
): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(`/api/projects/${encodeURIComponent(slug)}/script`, {
    method: "PUT",
    body: JSON.stringify({ sourceMd, expectedVersion }),
  });
}

export async function duplicateProject(slug: string): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(`/api/projects/${encodeURIComponent(slug)}/duplicate`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function deleteProject(slug: string): Promise<{ ok: boolean }> {
  return apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(slug)}`, {
    method: "DELETE",
  });
}

export async function openProjectFolder(slug: string): Promise<{ ok: boolean; path: string; openedInOs: boolean }> {
  return apiJson<{ ok: boolean; path: string; openedInOs: boolean }>(
    `/api/projects/${encodeURIComponent(slug)}/open-folder`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function validateDraft(sourceMd: string): Promise<{
  ok: boolean;
  errors: ValidationDiagnostic[];
  warnings: ValidationDiagnostic[];
  stats: { lineCount: number; shotCount: number; wordCount: number; estimatedDurationSec: number };
  copyErrorsText: string;
}> {
  return apiJson("/api/validate", {
    method: "POST",
    body: JSON.stringify({ sourceMd }),
  });
}

export async function fetchGuide(skillId: string, channelId: string): Promise<{ guide: string }> {
  const qs = new URLSearchParams({ skill: skillId, channel: channelId });
  return apiJson(`/api/guide?${qs.toString()}`);
}

export async function generateFromIdea(payload: {
  idea: string;
  skillId: string;
  channelId: string;
  useCache?: boolean;
  createProject?: boolean;
}): Promise<GeminiGenerateResponse> {
  return apiJson<GeminiGenerateResponse>("/api/gemini/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchSkills(): Promise<SkillSummary[]> {
  const data = await apiJson<{ skills: SkillSummary[] }>("/api/skills");
  return data.skills;
}

export async function fetchChannels(): Promise<ChannelSummary[]> {
  const data = await apiJson<{ channels: ChannelSummary[] }>("/api/channels");
  return data.channels;
}

export async function fetchCharacters(): Promise<CharacterItem[]> {
  const data = await apiJson<{ characters: CharacterItem[] }>("/api/characters");
  return data.characters;
}

export async function setCharacterApproval(id: string, approved: boolean): Promise<CharacterItem[]> {
  const data = await apiJson<{ characters: CharacterItem[] }>(
    `/api/characters/${encodeURIComponent(id)}/approval`,
    { method: "POST", body: JSON.stringify({ approved }) },
  );
  return data.characters;
}

export async function fetchSettings(): Promise<StudioSettingsData> {
  return apiJson<StudioSettingsData>("/api/settings");
}

export async function saveSettings(patch: Partial<StudioSettingsData>): Promise<StudioSettingsData> {
  return apiJson<StudioSettingsData>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export async function runSystemCheck(): Promise<DoctorReportData> {
  return apiJson<DoctorReportData>("/api/system-check", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function startProjectJob(
  slug: string,
  kind: "voice" | "stills" | "render",
  payload: Record<string, unknown> = {},
): Promise<{ job: ActiveJobSnapshot }> {
  return apiJson<{ job: ActiveJobSnapshot }>(
    `/api/projects/${encodeURIComponent(slug)}/jobs/${kind}`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function cancelProjectJob(slug: string): Promise<{ ok: boolean; message: string }> {
  return apiJson<{ ok: boolean; message: string }>(
    `/api/projects/${encodeURIComponent(slug)}/jobs/cancel`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function approveStill(
  slug: string,
  shotId: string,
  status: "pending" | "approved" | "flagged",
  note?: string,
): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(
    `/api/projects/${encodeURIComponent(slug)}/stills/${encodeURIComponent(shotId)}/approval`,
    { method: "POST", body: JSON.stringify({ status, note }) },
  );
}

export async function approveAllStills(slug: string): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(`/api/projects/${encodeURIComponent(slug)}/stills/approve-all`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}
