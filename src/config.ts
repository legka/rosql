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
