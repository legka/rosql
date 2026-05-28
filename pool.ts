import fs from "fs";
import mysql from "mysql2/promise";

const IDLE_MAX = 86_400_000; // 24 h in ms
const CONNECTION_LIMIT_MAX = 100;

let sslCaCache: Buffer | undefined;

let pool: mysql.Pool | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let poolGeneration = 0;
let shuttingDown = false;

export function getPoolStatus(): { active: boolean; generation: number } {
  return { active: pool !== null, generation: poolGeneration };
}

/** Parses MYSQL_IDLE_TIMEOUT_MS; defaults to 300 000 ms (5 min) for invalid input, minimum 10 000 ms (10s). */
export function parseIdleTimeout(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 300_000;
  return Math.max(num, 10_000);
}

/** Parses MYSQL_CONNECTION_LIMIT; defaults to 3 for invalid input and caps at CONNECTION_LIMIT_MAX (100). */
export function parseConnectionLimit(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 3;
  return Math.min(num, CONNECTION_LIMIT_MAX);
}

export function parseQueryMaxRows(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 1000;
  return Math.min(num, 100_000);
}

export function parseQueryTimeoutMs(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 30000;
  return Math.min(num, 300_000);
}

export function parseQueryMaxBytes(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 1048576;
  return Math.min(num, 10_485_760);
}

export function parseQueryMaxLength(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 16384;
  return Math.min(num, 1_048_576);
}

export function parseQueryMaxExplainRows(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 1000000;
  return Math.min(num, 100_000_000);
}

export function parseQueryMaxOffset(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 100000;
  return Math.min(num, 1_000_000);
}

export function parseQueryExplainMode(raw: string | undefined): string {
  if (raw === "warn") return "warn";
  return "reject";
}

export function buildSslConfig(): object | undefined {
  if (process.env.MYSQL_SSL !== "true") return undefined;
  const caPath = process.env.MYSQL_SSL_CA;
  const rejectUnauthorized = process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== "false";
  if (!caPath && rejectUnauthorized) {
    throw new Error(
      "MYSQL_SSL=true requires MYSQL_SSL_CA when certificate verification is enabled; set MYSQL_SSL_REJECT_UNAUTHORIZED=false to disable verification"
    );
  }
  let ca: Buffer | undefined;
  if (caPath) {
    if (!sslCaCache) sslCaCache = fs.readFileSync(caPath);
    ca = sslCaCache;
  }
  return { ca, rejectUnauthorized };
}

/** Resets the idle-close timer; uses poolGeneration to prevent stale callbacks from closing a newer pool. */
export function scheduleIdleClose() {
  const timeout = Math.min(parseIdleTimeout(process.env.MYSQL_IDLE_TIMEOUT_MS), IDLE_MAX);
  if (idleTimer) clearTimeout(idleTimer);
  const gen = poolGeneration;
  idleTimer = setTimeout(() => {
    if (gen !== poolGeneration || shuttingDown) return;
    const old = pool;
    pool = null;
    if (old) {
      old.end().catch((e) => {
        console.error("pool.end() failed:", e instanceof Error ? e.message : String(e));
      });
    }
  }, timeout);
}

/** Returns the singleton pool, creating it on first call and incrementing poolGeneration; arms the idle-close timer on every call. */
export function getPool(): mysql.Pool {
  if (shuttingDown) throw new Error("Server is shutting down");
  if (!pool) {
    const connectionLimit = parseConnectionLimit(process.env.MYSQL_CONNECTION_LIMIT);
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST || "localhost",
      port: Number(process.env.MYSQL_PORT) || 3306,
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      connectionLimit,
      multipleStatements: false,
      ssl: buildSslConfig(),
    });
    poolGeneration++;
  }
  scheduleIdleClose();
  return pool;
}

export async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (idleTimer) clearTimeout(idleTimer);
  if (pool) {
    const p = pool;
    pool = null;
    await p.end().catch(() => {});
  }
}
