import mysql from "mysql2/promise";
import pg from "pg";
import {
  IDLE_MAX,
  UnknownConnectionError,
  type ConnectionProfile,
  type QueryConfig,
} from "./config.js";
import { logVerbose } from "./env.js";
import { loadRuntimeConfig, summarizeProfiles, type ProfileSummary, type RuntimeConfig } from "./profile-file.js";

export interface DbConnection {
  query(sql: string | { sql: string; timeout?: number }): Promise<[any[], any[] | undefined]>;
  release(): void;
}

export interface DbPool {
  dialect: "mysql" | "postgres";
  limits: QueryConfig;
  query(sql: string, params?: readonly unknown[]): Promise<[any[], any]>;
  escapeId(name: string): string;
  getConnection(): Promise<DbConnection>;
  end(): Promise<void>;
}

type Slot = {
  pool: DbPool | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  generation: number;
};

function quotePgIdent(name: string): string {
  return name.split(".").map((part) => pg.escapeIdentifier(part)).join(".");
}

function wrapMysql(pool: mysql.Pool, limits: QueryConfig): DbPool {
  return {
    dialect: "mysql",
    limits,
    query: (sql, params) =>
      (params ? pool.query(sql, params as any[]) : pool.query(sql)) as Promise<[any[], any]>,
    escapeId: (name) => pool.escapeId(name),
    async getConnection() {
      const conn = await pool.getConnection();
      return {
        query: (sql) => conn.query(sql as any) as Promise<[any[], any[] | undefined]>,
        release: () => conn.release(),
      };
    },
    end: () => pool.end(),
  };
}

function wrapPg(pool: pg.Pool, limits: QueryConfig): DbPool {
  return {
    dialect: "postgres",
    limits,
    query: async (sql, params) => {
      const result = await pool.query(sql, params as any[] | undefined);
      return [result.rows, result.fields];
    },
    escapeId: quotePgIdent,
    async getConnection() {
      const client = await pool.connect();
      return {
        query: async (sql) => {
          const text = typeof sql === "string" ? sql : sql.sql;
          const result = await client.query(text);
          return [result.rows, result.fields];
        },
        release: () => client.release(),
      };
    },
    end: () => pool.end(),
  };
}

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

function idleTimeoutFor(profile: ConnectionProfile): number {
  return Math.min(profile.idleTimeoutMs, IDLE_MAX);
}

/** Parsed once per process. A later edit of the file does not affect an open pool. */
let runtimeCache: RuntimeConfig | undefined;

function runtimeConfig(): RuntimeConfig {
  if (!runtimeCache) runtimeCache = loadRuntimeConfig();
  return runtimeCache;
}

/** The profiles `getPool` can select, without secrets. Opens no pool. */
export function listProfiles(): ProfileSummary[] {
  return summarizeProfiles(runtimeConfig());
}

/** Resets the idle-close timer for one profile. No-arg calls target `default`. */
export function scheduleIdleClose(name = "default") {
  const runtime = runtimeConfig();
  const profile = runtime.profiles.find((item) => item.name === name);
  if (!profile) throw new UnknownConnectionError(name, runtime.profiles.map((item) => item.name));
  const timeout = idleTimeoutFor(profile);
  const slot = getSlot(name);
  if (slot.idleTimer) clearTimeout(slot.idleTimer);
  const gen = slot.generation;
  slot.idleTimer = setTimeout(() => {
    if (gen !== slot.generation || shuttingDown) return;
    const old = slot.pool;
    slot.pool = null;
    if (old) {
      logVerbose(`pool close: ${name}`);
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
function openPool(profile: ConnectionProfile): DbPool {
  const ssl = profile.resolvedSsl;
  if (profile.dialect === "postgres") {
    const pgPool = new pg.Pool({
      host: profile.host,
      port: profile.port,
      user: profile.user,
      password: profile.password,
      database: profile.database,
      max: profile.connectionLimit,
      ssl,
      statement_timeout: profile.query.timeoutMs,
    });
    // pg emits 'error' when an idle client loses its connection. Without a listener Node exits.
    pgPool.on("error", (e) => {
      console.error(`postgres pool error (${profile.name}):`, e instanceof Error ? e.message : String(e));
    });
    return wrapPg(pgPool, profile.query);
  }
  return wrapMysql(mysql.createPool({
    host: profile.host,
    port: profile.port,
    user: profile.user,
    password: profile.password,
    connectionLimit: profile.connectionLimit,
    multipleStatements: false,
    ssl,
  }), profile.query);
}

export function getPool(name?: string): DbPool {
  if (shuttingDown) throw new Error("Server is shutting down");
  const runtime = runtimeConfig();
  const key = (name === undefined ? runtime.defaultName : name).toLowerCase();
  const profiles = runtime.profiles;
  const profile = profiles.find((item) => item.name === key);
  if (!profile) {
    throw new UnknownConnectionError(name ?? key, profiles.map((item) => item.name));
  }
  const slot = getSlot(key);
  logVerbose(`profile: ${profile.name} dialect=${profile.dialect} host=${profile.host}`);
  if (!slot.pool) {
    logVerbose(`pool open: ${profile.name}`);
    slot.pool = openPool(profile);
    slot.generation++;
  }
  scheduleIdleClose(key);
  return slot.pool;
}

export async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const endings: Promise<unknown>[] = [];
  for (const [name, slot] of slots) {
    if (slot.idleTimer) clearTimeout(slot.idleTimer);
    if (slot.pool) {
      logVerbose(`pool close: ${name}`);
      const pool = slot.pool;
      slot.pool = null;
      endings.push(pool.end().catch(() => {}));
    }
  }
  await Promise.all(endings);
}
