import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatErrorsForAuthor,
  loadChannels,
  loadSkills,
  parseVideoMarkdown,
} from "@meocam/parser";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const copyErrorsMode = args.includes("--copy-errors");
const targetFileArg = args.find((a) => !a.startsWith("--"));

if (!targetFileArg) {
  process.stderr.write("Usage: pnpm studio:validate <path/to/video.md> [--json] [--copy-errors]\n");
  process.exit(1);
}

const resolvedTarget = path.resolve(process.cwd(), targetFileArg);
if (!fs.existsSync(resolvedTarget)) {
  process.stderr.write(`File not found: ${resolvedTarget}\n`);
  process.exit(1);
}

const rawInput = fs.readFileSync(resolvedTarget, "utf8");
const skills = loadSkills(path.join(workspaceRoot, "skills"));
const channels = loadChannels(path.join(workspaceRoot, "channels"));

const result = parseVideoMarkdown(rawInput, { skills, channels });

if (jsonMode) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(result.ok ? 0 : 1);
}

if (copyErrorsMode) {
  const defaultSkill = skills["cartoon-3d"];
  const defaultChannel = channels["meo-cam"];
  const catalog = defaultSkill?.enabled ? defaultSkill.catalog : undefined;
  const voices = defaultChannel ? Object.keys(defaultChannel.config.voices) : undefined;
  process.stdout.write(
    `${formatErrorsForAuthor(result.errors, { catalog, voices, warnings: result.warnings })}\n`,
  );
  process.exit(result.ok ? 0 : 1);
}

process.stdout.write(`File     : ${resolvedTarget}\n`);
process.stdout.write(`Status   : ${result.ok ? "VALID" : "INVALID"}\n`);
process.stdout.write(
  `Stats    : ${result.stats.shotCount} shots, ${result.stats.lineCount} dialogue lines, ` +
    `${result.stats.wordCount} words, ~${result.stats.estimatedDurationSec}s\n`,
);

if (result.bundle) {
  process.stdout.write(
    `Project  : slug=${result.bundle.project.slug} | skill=${result.bundle.project.skillId}@${result.bundle.project.skillVersion} | channel=${result.bundle.project.channelId}\n`,
  );
}

if (result.errors.length > 0) {
  process.stdout.write(`\nErrors (${result.errors.length}):\n`);
  for (const err of result.errors) {
    const bad = err.badValue ? ` | bad="${err.badValue}"` : "";
    const suggest = err.suggestion ? ` | suggestion="${err.suggestion}"` : "";
    process.stdout.write(`  Line ${err.line} [${err.code}]: ${err.message}${bad}${suggest}\n`);
  }
}

if (result.warnings.length > 0) {
  process.stdout.write(`\nWarnings (${result.warnings.length}):\n`);
  for (const warn of result.warnings) {
    process.stdout.write(`  Line ${warn.line} [${warn.code}]: ${warn.message}\n`);
  }
}

if (!result.ok) {
  process.exitCode = 1;
}
