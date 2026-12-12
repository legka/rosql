import fs from "fs";
import mysql from "mysql2/promise";
import pg from "pg";
import {
  IDLE_MAX,
  mysqlVar,
  parseIdleTimeout,
  UnknownConnectionError,
  type ConnectionProfile,
  type QueryConfig,
} from "./config.js";
import { loadRuntimeConfig } from "./profile-file.js";

export interface DbConnection {
  query(sql: string | { sql: string; timeout?: number }): Promise<[any[], any[] | undefined]>;
  release(): void;
}

export interface DbPool {
  dialect: "mysql" | "postgres";
  limits: QueryConfig;
  query(sql: string): Promise<[any[], any]>;
  escapeId(name: string): string;
  getConnection(): Promise<DbConnection>;
  end(): Promise<void>;
}

const sslCaCache = new Map<string, Buffer>();

type Env = Record<string, string | undefined>;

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
    query: (sql) => pool.query(sql) as Promise<[any[], any]>,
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
    query: async (sql) => {
      const result = await pool.query(sql);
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
  const profile = loadRuntimeConfig().profiles.find((item) => item.name === name);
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
function openPool(profile: ConnectionProfile): DbPool {
  const ssl = profile.sslSource === "resolved" ? profile.resolvedSsl : buildSslConfig(process.env, profile.prefix);
  if (profile.dialect === "postgres") {
    return wrapPg(new pg.Pool({
      host: profile.host,
      port: profile.port,
      user: profile.user,
      password: profile.password,
      database: profile.database,
      max: profile.connectionLimit,
      ssl,
      statement_timeout: profile.query.timeoutMs,
    }), profile.query);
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
  const runtime = loadRuntimeConfig();
  const key = (name === undefined ? runtime.defaultName : name).toLowerCase();
  const profiles = runtime.profiles;
  const profile = profiles.find((item) => item.name === key);
  if (!profile) {
    throw new UnknownConnectionError(name ?? key, profiles.map((item) => item.name));
  }
  const slot = getSlot(key);
  if (!slot.pool) {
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
