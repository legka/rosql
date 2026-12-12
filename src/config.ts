/** Upper bound for the idle-close timer. Applied by scheduleIdleClose(), not by parseIdleTimeout(). */
export const IDLE_MAX = 86_400_000; // 24 h in ms
const CONNECTION_LIMIT_MAX = 100;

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

export type ExplainMode = "reject" | "warn";

export function parseQueryExplainMode(raw: string | undefined): ExplainMode {
  if (raw === "warn") return "warn";
  return "reject";
}

export function parseQueryMaxOffset(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 100000;
  return Math.min(num, 1_000_000);
}

export interface QueryConfig {
  maxRows: number;
  timeoutMs: number;
  maxBytes: number;
  maxLength: number;
  maxExplainRows: number;
  explainMode: ExplainMode;
  maxOffset: number;
}

export function getQueryConfig(env: Record<string, string | undefined> = process.env): QueryConfig {
  return {
    maxRows: parseQueryMaxRows(env.MYSQL_QUERY_MAX_ROWS),
    timeoutMs: parseQueryTimeoutMs(env.MYSQL_QUERY_TIMEOUT_MS),
    maxBytes: parseQueryMaxBytes(env.MYSQL_QUERY_MAX_BYTES),
    maxLength: parseQueryMaxLength(env.MYSQL_QUERY_MAX_LENGTH),
    maxExplainRows: parseQueryMaxExplainRows(env.MYSQL_QUERY_MAX_EXPLAIN_ROWS),
    explainMode: parseQueryExplainMode(env.MYSQL_QUERY_EXPLAIN_MODE),
    maxOffset: parseQueryMaxOffset(env.MYSQL_QUERY_MAX_OFFSET),
  };
}

export type ConnectionDialect = "mysql" | "postgres";

export interface ConnectionProfile {
  name: string;
  title?: string;
  description?: string;
  dialect: ConnectionDialect;
  /** Empty for the default profile; otherwise the uppercased name, e.g. `DB1`. */
  prefix: string;
  host: string;
  port: number;
  /** Postgres database name. Unused by MySQL pools. */
  database: string | undefined;
  user: string | undefined;
  password: string | undefined;
  connectionLimit: number;
  idleTimeoutMs: number;
  /** Resolved query limits, after `[common]` defaults and per-profile overrides. */
  query: QueryConfig;
  /** Env profiles read SSL from `MYSQL_*` at pool creation. File profiles carry the result. */
  sslSource: "env" | "resolved";
  resolvedSsl?: object;
}

export class ConnectionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectionConfigError";
  }
}

export class UnknownConnectionError extends Error {
  constructor(name: string, known: string[]) {
    super(`Unknown connection "${name}". Known connections: ${known.join(", ")}`);
    this.name = "UnknownConnectionError";
  }
}

const CONNECTION_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

type Env = Record<string, string | undefined>;

export function mysqlVar(prefix: string, suffix: string): string {
  return prefix ? `MYSQL_${prefix}_${suffix}` : `MYSQL_${suffix}`;
}

/** Unset or `mysql` stays MySQL. `postgres` and `postgresql` select Postgres. */
export function parseDialect(raw: string | undefined): ConnectionDialect {
  if (raw === undefined || raw === "" || raw === "mysql") return "mysql";
  if (raw === "postgres" || raw === "postgresql") return "postgres";
  throw new ConnectionConfigError(`Invalid dialect "${raw}". Expected mysql or postgres`);
}

function profileFrom(env: Env, name: string, prefix: string): ConnectionProfile {
  const dialect = parseDialect(env[mysqlVar(prefix, "DIALECT")]);
  const database = env[mysqlVar(prefix, "DATABASE")];
  return {
    name,
    dialect,
    prefix,
    host: env[mysqlVar(prefix, "HOST")] || "localhost",
    port: Number(env[mysqlVar(prefix, "PORT")]) || (dialect === "postgres" ? 5432 : 3306),
    database: dialect === "postgres" ? database || "postgres" : database,
    user: env[mysqlVar(prefix, "USER")],
    password: env[mysqlVar(prefix, "PASSWORD")],
    connectionLimit: parseConnectionLimit(env[mysqlVar(prefix, "CONNECTION_LIMIT")]),
    idleTimeoutMs: parseIdleTimeout(env[mysqlVar(prefix, "IDLE_TIMEOUT_MS")]),
    query: getQueryConfig(env),
    sslSource: "env",
  };
}

/** Parses `MYSQL_CONNECTIONS`. Empty or unset means no extra profiles. */
export function parseConnectionNames(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const part of raw.split(",")) {
    const token = part.trim();
    if (!token || !CONNECTION_NAME_RE.test(token) || token.toLowerCase() === "default") {
      throw new ConnectionConfigError(`Invalid connection name "${token}" in MYSQL_CONNECTIONS`);
    }
    const key = token.toLowerCase();
    if (seen.has(key)) {
      throw new ConnectionConfigError(`Duplicate connection name "${token}" in MYSQL_CONNECTIONS`);
    }
    seen.add(key);
    names.push(key);
  }
  return names;
}

/** Default profile first, then each name in `MYSQL_CONNECTIONS`. */
export function loadConnectionProfiles(env: Env = process.env): ConnectionProfile[] {
  const names = parseConnectionNames(env.MYSQL_CONNECTIONS);
  const profiles = [profileFrom(env, "default", "")];
  for (const name of names) {
    profiles.push(profileFrom(env, name, name.toUpperCase()));
  }
  return profiles;
}
