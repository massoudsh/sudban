#!/usr/bin/env node
/**
 * Brings up the Compose `db` service and points DATABASE_URL at it from the host.
 *
 * Why this exists: `db` is a Compose service name and only resolves inside the
 * Compose network. Running `npx prisma migrate deploy` on the host therefore
 * needs `localhost` plus the published port. This script starts the container,
 * finds a free host port (5432 is often already taken by a local Postgres),
 * writes POSTGRES_PASSWORD / POSTGRES_PORT / DATABASE_URL into .env and waits
 * until the port accepts connections.
 *
 * Usage:
 *   npm run db:up              # start db and fix .env
 *   npm run db:up -- --dry-run # print what would change, touch nothing
 *
 * The password is generated once and never printed.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ENV_FILE = path.resolve(process.cwd(), ".env");
const DRY = process.argv.includes("--dry-run");

const C = { red: "\u001b[31m", green: "\u001b[32m", yellow: "\u001b[33m", dim: "\u001b[2m", off: "\u001b[0m" };
const say = (line = "") => process.stdout.write(`${line}\n`);
const fail = (message) => {
  say(`${C.red}${message}${C.off}`);
  process.exit(1);
};

function readLines(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];
}

function getValue(lines, key) {
  const prefix = `${key}=`;
  const line = lines.find((candidate) => candidate.startsWith(prefix));
  if (!line) return "";
  let value = line.slice(prefix.length).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value;
}

function setValue(lines, key, value) {
  const prefix = `${key}=`;
  const index = lines.findIndex((line) => line.startsWith(prefix));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
}

/** True when nothing is listening on the port. */
function portFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    let settled = false;
    const finish = (free) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(free);
    };
    socket.setTimeout(400);
    socket.once("connect", () => finish(false));
    socket.once("timeout", () => finish(true));
    socket.once("error", () => finish(true));
  });
}

async function waitForPort(port, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await portFree(port))) return true;
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return false;
}

function docker(args) {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** Port already published for the running `db` container, or null. */
function runningPort() {
  if (DRY) return null;
  try {
    const output = docker(["compose", "port", "db", "5432"]);
    const port = Number(output.split(":").pop());
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

async function main() {
  const lines = readLines(ENV_FILE);

  if (!DRY) {
    try {
      docker(["compose", "version"]);
    } catch {
      fail(
        [
          "Docker is not available, so the database cannot be started.",
          "",
          "Either install Docker, or point DATABASE_URL at a Postgres you already run:",
          '  DATABASE_URL="postgresql://user:password@localhost:5432/sudban?schema=public"',
          "then run: npx prisma migrate deploy",
        ].join("\n"),
      );
    }
  }

  const user = getValue(lines, "POSTGRES_USER") || "sudban";
  const database = getValue(lines, "POSTGRES_DB") || "sudban";

  let password = getValue(lines, "POSTGRES_PASSWORD");
  let generatedPassword = false;
  if (!password) {
    password = crypto.randomBytes(18).toString("base64url");
    generatedPassword = true;
  }

  // Reuse the running container's port when there is one; otherwise take the
  // first free port so a local Postgres on 5432 does not block startup.
  let port = runningPort();
  if (port && (await portFree(port))) port = null;

  if (!port) {
    const start = Number(getValue(lines, "POSTGRES_PORT")) || 5432;
    for (let candidate = start; candidate < start + 12; candidate += 1) {
      if (await portFree(candidate)) {
        port = candidate;
        break;
      }
    }
  }

  if (!port) fail("No free host port found in the 5432-5443 range. Free one and retry.");

  const url = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@localhost:${port}/${database}?schema=public`;

  setValue(lines, "POSTGRES_PASSWORD", password);
  setValue(lines, "POSTGRES_PORT", String(port));
  setValue(lines, "DATABASE_URL", `"${url}"`);

  say(`${C.dim}database${C.off} ${database}`);
  say(`${C.dim}user${C.off}     ${user}`);
  say(`${C.dim}port${C.off}     ${port}`);
  say(`${C.dim}url${C.off}      postgresql://${user}:***@localhost:${port}/${database}?schema=public`);
  if (generatedPassword) {
    say(`${C.yellow}Generated a new POSTGRES_PASSWORD and wrote it to .env.${C.off}`);
    say(`${C.yellow}If this database already exists with another password, set POSTGRES_PASSWORD to that value instead.${C.off}`);
  }
  say("");

  if (DRY) {
    say(`${C.green}dry run: .env and Docker were left untouched.${C.off}`);
    return;
  }

  fs.writeFileSync(ENV_FILE, `${lines.join("\n")}\n`);
  say(`wrote ${path.relative(process.cwd(), ENV_FILE)}`);

  say("starting db ...");
  try {
    docker(["compose", "up", "-d", "db"]);
  } catch (error) {
    const detail = error.stderr?.toString().trim() || error.message;
    fail(`docker compose up -d db failed:\n${detail}`);
  }

  say(`waiting for port ${port} ...`);
  if (!(await waitForPort(port))) {
    fail(
      [
        `The database did not accept connections on ${port} within 90s.`,
        "Check the container logs: docker compose logs db",
        "If the volume was created with a different password, run: docker compose down -v",
      ].join("\n"),
    );
  }

  say(`${C.green}database is reachable on localhost:${port}.${C.off}`);
  say("");
  say("Next:");
  say("  npx prisma migrate deploy");
  say("  npm run dev");
}

await main();
