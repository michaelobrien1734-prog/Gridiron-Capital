// Local PostgreSQL for development, using the real Postgres binaries shipped
// in the embedded-postgres npm package. Free; no system install needed.
//
//   npm run db:start   start in the background (creates ./.pgdata on first run)
//   npm run db:stop    stop it
//
// Connection: postgres://postgres:postgres@localhost:5433/hardwood
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";

const PORT = 5433;
const DATA = resolve(".pgdata");
const LOG = resolve(".pgdata.log");

const PLATFORM_PKG = {
  win32: "windows-x64",
  darwin: process.arch === "arm64" ? "darwin-arm64" : "darwin-x64",
  linux: process.arch === "arm64" ? "linux-arm64" : "linux-x64",
}[process.platform];
// The platform package exports absolute paths to pg_ctl / initdb.
const bins = await import(`@embedded-postgres/${PLATFORM_PKG}`);
const exe = (name) => bins[name];

async function start() {
  if (!existsSync(DATA)) {
    const tmp = mkdtempSync(join(tmpdir(), "pgpw-"));
    const pw = join(tmp, "pw");
    writeFileSync(pw, "postgres\n");
    // UTF-8 so names like Jokić / Dončić store correctly (Windows defaults to WIN1252).
    execFileSync(exe("initdb"), ["-D", DATA, "-U", "postgres", "--pwfile", pw, "--encoding=UTF8", "--locale=C", "--auth=md5"], { stdio: "inherit" });
    rmSync(tmp, { recursive: true, force: true });
  }
  try {
    execFileSync(exe("pg_ctl"), ["status", "-D", DATA], { stdio: "ignore" });
    console.log("Postgres already running.");
  } catch {
    if (process.platform === "win32") {
      // On Windows, Postgres started from a terminal shares its console and dies on the next Ctrl+C
      // sent to that console (e.g. when a dev server or script is stopped). Start it in its own
      // hidden window instead so it keeps running independently.
      const args = `start -D "${DATA}" -l "${LOG}" -o "-p ${PORT}" -w`;
      execFileSync("powershell.exe", [
        "-NoProfile", "-Command",
        // -PassThru + WaitForExit waits for pg_ctl only (-Wait would also wait for the server it starts).
        `$p = Start-Process -FilePath '${exe("pg_ctl")}' -ArgumentList '${args.replace(/'/g, "''")}' -WindowStyle Hidden -PassThru; $p.WaitForExit()`,
      ], { stdio: "inherit" });
    } else {
      const child = spawn(exe("pg_ctl"), ["start", "-D", DATA, "-l", LOG, "-o", `-p ${PORT}`, "-w"], { stdio: "ignore", detached: true });
      await new Promise((res, rej) => child.on("exit", (c) => (c === 0 ? res() : rej(new Error(`pg_ctl exited ${c}; see ${LOG}`)))));
    }
  }
  const client = new pg.Client({ connectionString: `postgres://postgres:postgres@localhost:${PORT}/postgres` });
  await client.connect();
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = 'hardwood'");
  if (!rowCount) await client.query("CREATE DATABASE hardwood");
  await client.end();
  console.log(`Postgres ready: postgres://postgres:postgres@localhost:${PORT}/hardwood`);
}

function stop() {
  execFileSync(exe("pg_ctl"), ["stop", "-D", DATA, "-m", "fast"], { stdio: "inherit" });
}

const cmd = process.argv[2] ?? "start";
if (cmd === "stop") stop();
else await start();
