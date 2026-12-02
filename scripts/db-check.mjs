#!/usr/bin/env node
/**
 * Preflight for DATABASE_URL.
 *
 * The usual failure is running Prisma on the host with the Compose URL
 * (`...@db:5432/...`): `db` only resolves inside the Compose network, so
 * Prisma reports P1001 "Can't reach database server at db:5432".
 *
 * Usage: npm run db:check
 * Exit code 0 when the database answers, 1 otherwise. The password is never printed.
 */
import net from "node:net";
import fs from "node:fs";
import path from "node:path";

// Read .env without depending on node_modules, so the check works before `npm ci`.
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!key || key in process.env) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnv(path.resolve(process.cwd(), ".env"));

const RED = "\u001b[31m";
const GREEN = "\u001b[32m";
const YELLOW = "\u001b[33m";
const DIM = "\u001b[2m";
const OFF = "\u001b[0m";

const say = (line = "") => process.stdout.write(`${line}\n`);
const bad = (line) => say(`${RED}${line}${OFF}`);
const good = (line) => say(`${GREEN}${line}${OFF}`);
const warn = (line) => say(`${YELLOW}${line}${OFF}`);

const inContainer = fs.existsSync("/.dockerenv") || process.env.WAIT_FOR_DB === "true";

function fail(lines) {
  for (const line of lines) say(line);
  process.exit(1);
}

const raw = process.env.DATABASE_URL;
if (!raw) {
  fail([
    `${RED}DATABASE_URL is not set.${OFF}`,
    "",
    "Host run (npm run dev / npx prisma migrate deploy):",
    '  DATABASE_URL="postgresql://sudban:YOUR_PASSWORD@localhost:5432/sudban?schema=public"',
    "",
    "Docker Compose: leave DATABASE_URL alone — compose builds its own URL",
    "against the `db` service from POSTGRES_* in .env.",
  ]);
}

let url;
try {
  url = new URL(raw);
} catch {
  fail([`${RED}DATABASE_URL is not a valid URL.${OFF}`, `Got: ${raw.replace(/:[^:@/]*@/, ":***@")}`]);
}

if (!/^postgres(ql)?:$/.test(url.protocol)) {
  fail([`${RED}DATABASE_URL must use postgresql:// (got ${url.protocol}).${OFF}`]);
}

const host = url.hostname;
const port = Number(url.port || 5432);
const database = url.pathname.replace(/^\//, "") || "(none)";
const user = decodeURIComponent(url.username) || "(none)";

say(`${DIM}host${OFF}     ${host}`);
say(`${DIM}port${OFF}     ${port}`);
say(`${DIM}database${OFF} ${database}`);
say(`${DIM}user${OFF}     ${user}`);
say(`${DIM}context${OFF}  ${inContainer ? "inside a container" : "on the host"}${OFF}`);
say("");

if (host === "db" && !inContainer) {
  fail([
    `${RED}The host "db" is the Compose service name.${OFF}`,
    "Outside Docker it does not resolve, which is exactly the P1001 error.",
    "",
    "Fix for a host run — point at the published port instead:",
    '  DATABASE_URL="postgresql://sudban:YOUR_PASSWORD@localhost:5432/sudban?schema=public"',
    "",
    "Fix for Docker — do not run prisma on the host at all:",
    "  docker compose up -d db migrate",
  ]);
}

const socket = net.createConnection({ host, port });
let settled = false;

const finish = (ok, message) => {
  if (settled) return;
  settled = true;
  socket.destroy();
  if (ok) {
    good(`reachable: ${host}:${port}`);
    say("Run: npx prisma migrate deploy");
    process.exit(0);
  }
  bad(`cannot reach ${host}:${port} — ${message}`);
  say("");
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
    say("Nothing is listening on that port on this machine. Either:");
    say("  - start the database:   docker compose up -d db");
    say("  - or use your local Postgres and create the database/user first.");
    say("  - if 5432 is already taken, publish on another port:");
    say("      POSTGRES_PORT=5433 in .env, then DATABASE_URL=...@localhost:5433/...");
  } else {
    say(`Check that ${host} resolves and that the server accepts connections.`);
    say("For Docker the host must be the service name `db`, and only inside Compose.");
  }
  process.exit(1);
};

socket.setTimeout(3000);
socket.once("connect", () => finish(true));
socket.once("timeout", () => finish(false, "timed out after 3s"));
socket.once("error", (error) => finish(false, error.code || error.message));
