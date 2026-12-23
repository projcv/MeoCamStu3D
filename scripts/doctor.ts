import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatDoctorReport, runDoctor } from "./lib/doctor-core.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

const jsonMode = process.argv.includes("--json");
const strictMode = process.argv.includes("--strict");

const report = await runDoctor(workspaceRoot);

if (jsonMode) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${formatDoctorReport(report)}\n`);
}

if (strictMode && report.summary.fail > 0) {
  process.exitCode = 1;
}
