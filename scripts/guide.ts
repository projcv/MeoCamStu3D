import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateAuthorGuide, loadChannel, loadSkills } from "@meocam/parser";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

const args = process.argv.slice(2);

function getFlag(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

const skillId = args.find((a, idx) => !a.startsWith("--") && (idx === 0 || !args[idx - 1]?.startsWith("--")));
const channelId = getFlag("--channel") ?? "meo-cam";
const outPathArg = getFlag("--out");

if (!skillId) {
  process.stderr.write("Usage: pnpm studio:guide <skillId> --channel <channelId> [--out <file.md>]\n");
  process.exit(1);
}

const skills = loadSkills(path.join(workspaceRoot, "skills"));
const skill = skills[skillId];
if (!skill) {
  process.stderr.write(`Skill '${skillId}' not found. Available: ${Object.keys(skills).join(", ") || "none"}\n`);
  process.exit(1);
}
if (!skill.enabled) {
  process.stderr.write(`Skill '${skillId}' is disabled: ${skill.reason}\n`);
  process.exit(1);
}

const channel = loadChannel(path.join(workspaceRoot, "channels"), channelId);
const guideMarkdown = generateAuthorGuide({ skill, channel });

if (outPathArg) {
  const resolvedOut = path.resolve(process.cwd(), outPathArg);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, guideMarkdown, "utf8");
  process.stdout.write(`Guide written to ${resolvedOut} (${guideMarkdown.length} chars)\n`);
} else {
  process.stdout.write(`${guideMarkdown}\n`);
}
