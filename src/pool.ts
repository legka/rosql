import fs from "fs";
import mysql from "mysql2/promise";
import {
  IDLE_MAX,
  loadConnectionProfiles,
  mysqlVar,
  parseIdleTimeout,
  UnknownConnectionError,
  type ConnectionProfile,
} from "./config.js";

const sslCaCache = new Map<string, Buffer>();

type Env = Record<string, string | undefined>;

type Slot = {
  pool: mysql.Pool | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  generation: number;
};

const slots = new Map<string, Slot>();
let shuttingDown = false;

function getSlot(name: string): Slot {
  let slot = slots.get(name);
  if (!slot) {
    slot = { pool: null, idleTimer: null, generation: 0 };
    slots.set(name, slot);
  }
  return slot;
}

export function getPoolStatus(name = "default"): { active: boolean; generation: number } {
  const slot = slots.get(name);
  if (!slot) return { active: false, generation: 0 };
  return { active: slot.pool !== null, generation: slot.generation };
}

export function buildSslConfig(env: Env = process.env, prefix = ""): object | undefined {
  const sslKey = mysqlVar(prefix, "SSL");
  if (env[sslKey] !== "true") return undefined;
  const caKey = mysqlVar(prefix, "SSL_CA");
  const rejectKey = mysqlVar(prefix, "SSL_REJECT_UNAUTHORIZED");
  const caPath = env[caKey];
  const rejectUnauthorized = env[rejectKey] !== "false";
  if (!caPath && rejectUnauthorized) {
    throw new Error(
      `${sslKey}=true requires ${caKey} when certificate verification is enabled; set ${rejectKey}=false to disable verification`
    );
  }
  let ca: Buffer | undefined;
  if (caPath) {
    let cached = sslCaCache.get(caPath);
    if (!cached) {
      cached = fs.readFileSync(caPath);
      sslCaCache.set(caPath, cached);
    }
    ca = cached;
  }
  return { ca, rejectUnauthorized };
}

function idleTimeoutFor(profile: ConnectionProfile | undefined): number {
  const raw = profile?.idleTimeoutMs ?? parseIdleTimeout(process.env.MYSQL_IDLE_TIMEOUT_MS);
  return Math.min(raw, IDLE_MAX);
}

/** Resets the idle-close timer for one profile. No-arg calls target `default`. */
export function scheduleIdleClose(name = "default") {
  const profiles = loadConnectionProfiles();
  const profile = profiles.find((item) => item.name === name);
  const timeout = idleTimeoutFor(profile);
  const slot = getSlot(name);
  if (slot.idleTimer) clearTimeout(slot.idleTimer);
  const gen = slot.generation;
  slot.idleTimer = setTimeout(() => {
    if (gen !== slot.generation || shuttingDown) return;
    const old = slot.pool;
    slot.pool = null;
    if (old) {
      old.end().catch((e) => {
        console.error("pool.end() failed:", e instanceof Error ? e.message : String(e));
      });
    }
  }, timeout);
}

/**
 * Returns the profile's pool, creating it on first use.
 * No-arg calls return the `default` profile. The name is matched case-insensitively.
 */
export function getPool(name = "default"): mysql.Pool {
  if (shuttingDown) throw new Error("Server is shutting down");
  const profiles = loadConnectionProfiles();
  const key = name.toLowerCase();
  const profile = profiles.find((item) => item.name === key);
  if (!profile) {
    throw new UnknownConnectionError(name, profiles.map((item) => item.name));
  }
  const slot = getSlot(key);
  if (!slot.pool) {
    const connectionLimit = profile.connectionLimit;
    slot.pool = mysql.createPool({
      host: profile.host,
      port: profile.port,
      user: profile.user,
      password: profile.password,
      connectionLimit,
      multipleStatements: false,
      ssl: buildSslConfig(process.env, profile.prefix),
    });
    slot.generation++;
  }
  scheduleIdleClose(key);
  return slot.pool;
}

export async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const endings: Promise<unknown>[] = [];
  for (const slot of slots.values()) {
    if (slot.idleTimer) clearTimeout(slot.idleTimer);
    if (slot.pool) {
      const pool = slot.pool;
      slot.pool = null;
      endings.push(pool.end().catch(() => {}));
    }
  }
  await Promise.all(endings);
}
