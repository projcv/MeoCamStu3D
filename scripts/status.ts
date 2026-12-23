import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSkills } from "@meocam/parser";
import {
  inspectProjectJob,
  recoverInterruptedProjects,
  type ProjectStatusReport,
} from "@meocam/pipeline";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const noRecover = args.includes("--no-recover");
const targetArg = args.find((a) => !a.startsWith("-"));

const installedSkills = loadSkills(path.join(workspaceRoot, "skills"));

function printReport(r: ProjectStatusReport): void {
  const name = r.slug ?? path.basename(r.projectDir);
  console.log(`Project : ${name} (${r.projectDir})`);
  console.log(
    `State   : ${r.state}${r.recoveredToInterrupted ? " (recovered from crashed run)" : ""}${r.lockActive ? ` [LOCKED pid=${r.lockPid}]` : ""}`,
  );
  console.log(
    `Cache   : audio=${r.cachedAudioLines}/${r.totalAudioLines} lines | render=${r.completedChunks}/${r.totalChunks} chunks | out.mp4=${r.hasOutMp4 ? "yes" : "no"} | resumable=${r.resumable ? "yes" : "no"}`,
  );
  if (r.skillVersionWarning) {
    console.log(`Warning : ${r.skillVersionWarning}`);
  }
  if (r.error) {
    console.log(`Error   : [${r.error.step}] ${r.error.message} (hint: ${r.error.hint})`);
  }
}

if (targetArg) {
  const projectDir = path.resolve(process.cwd(), targetArg);
  const report = inspectProjectJob(projectDir, {
    recover: !noRecover,
    installedSkills,
  });
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
} else {
  const projectsRoot = path.join(workspaceRoot, "projects");
  const reports = recoverInterruptedProjects(projectsRoot, { installedSkills });
  if (jsonMode) {
    console.log(JSON.stringify({ projectsRoot, count: reports.length, projects: reports }, null, 2));
  } else if (reports.length === 0) {
    console.log(`No projects found in ${projectsRoot}`);
  } else {
    for (const r of reports) {
      printReport(r);
      console.log("");
    }
  }
}
