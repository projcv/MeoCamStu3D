import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface CachedIdeaEntry {
  version: 1;
  key: string;
  createdAt: string;
  model: string;
  skillId: string;
  skillVersion: string;
  channelId: string;
  idea: string;
  sourceMd: string;
  roundsUsed: number;
  repairsUsed: number;
}

export interface IdeaCacheKeyInput {
  model: string;
  skillId: string;
  skillVersion: string;
  channelId: string;
  catalogHash: string;
  idea: string;
}

export function computeCatalogHash(catalog: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(catalog))
    .digest("hex")
    .slice(0, 16);
}

export function computeIdeaCacheKey(input: IdeaCacheKeyInput): string {
  const normalized = JSON.stringify({
    v: 1,
    model: input.model.trim(),
    skillId: input.skillId.trim(),
    skillVersion: input.skillVersion.trim(),
    channelId: input.channelId.trim(),
    catalogHash: input.catalogHash,
    idea: input.idea.trim().normalize("NFC"),
  });
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

export class LlmDiskCache {
  readonly cacheDir: string;

  constructor(cacheDir: string) {
    this.cacheDir = path.resolve(cacheDir);
  }

  private getEntryPath(key: string): string {
    const safeKey = key.replace(/[^a-f0-9]/gi, "");
    return path.join(this.cacheDir, `${safeKey}.json`);
  }

  read(key: string): CachedIdeaEntry | null {
    const filePath = this.getEntryPath(key);
    if (!fs.existsSync(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<CachedIdeaEntry>;
      if (
        parsed &&
        parsed.version === 1 &&
        typeof parsed.sourceMd === "string" &&
        parsed.sourceMd.trim().length > 0
      ) {
        return parsed as CachedIdeaEntry;
      }
      return null;
    } catch {
      return null;
    }
  }

  write(entry: CachedIdeaEntry): void {
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const filePath = this.getEntryPath(entry.key);
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(entry, null, 2)}\n`, "utf8");
    fs.renameSync(tmpPath, filePath);
  }
}
