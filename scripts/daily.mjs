// Daily job: refresh NBA stats (Python pipeline), refresh imported leagues, then recompute values and save today's snapshot.
// Usage: npm run daily   (add -- --full to re-fetch past seasons)
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const venvPython =
  process.platform === "win32" ? join("pipeline", ".venv", "Scripts", "python.exe") : join("pipeline", ".venv", "bin", "python");

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const extra = process.argv.slice(2);
run(existsSync(venvPython) ? join(process.cwd(), venvPython) : "python3", ["-m", "nba_pipeline.run_daily", ...extra], "pipeline");
// Refresh imported leagues (rosters, records, scores) before recomputing values.
run(process.execPath, [join("node_modules", "tsx", "dist", "cli.mjs"), "scripts/refresh-leagues.ts"], ".");
run(process.execPath, [join("node_modules", "tsx", "dist", "cli.mjs"), "scripts/run-model.ts"], ".");
