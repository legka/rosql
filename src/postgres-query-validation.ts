import pkg from "node-sql-parser/build/postgresql.js";
import { NAME_MAX, NAME_RE, validateDatabaseName } from "./validation.js";
import type { ValidateSelectQueryResult } from "./query-validation.js";

const { Parser } = pkg;
const parser = new Parser();

const DANGEROUS_FUNCTIONS = new Set([
  "pg_sleep",
  "pg_sleep_for",
  "pg_sleep_until",
  "pg_read_file",
  "pg_read_file_old",
  "pg_read_binary_file",
  "pg_ls_dir",
  "pg_ls_logdir",
  "pg_ls_waldir",
  "pg_ls_tmpdir",
  "pg_ls_archive_statusdir",
  "pg_ls_logicalmapdir",
  "pg_ls_replslotdir",
  "pg_stat_file",
  "lo_import",
  "lo_export",
  "lo_from_bytea",
  "lo_get",
  "lo_put",
  "dblink",
  "dblink_exec",
  "dblink_connect",
  "dblink_connect_u",
  "dblink_send_query",
  "dblink_open",
  // These run SQL given as text, which this validator never parses.
  "query_to_xml",
  "query_to_xmlschema",
  "query_to_xml_and_xmlschema",
  "cursor_to_xml",
  "cursor_to_xmlschema",
  "ts_stat",
  "ts_rewrite",
  "xpath_table",
  // These dump whole tables, schemas, or databases by name, outside the schema.table check.
  "table_to_xml",
  "table_to_xmlschema",
  "table_to_xml_and_xmlschema",
  "schema_to_xml",
  "schema_to_xmlschema",
  "schema_to_xml_and_xmlschema",
  "database_to_xml",
  "database_to_xmlschema",
  "database_to_xml_and_xmlschema",
  "pg_advisory_lock",
  "pg_advisory_lock_shared",
  "pg_try_advisory_lock",
  "pg_try_advisory_lock_shared",
  "pg_advisory_xact_lock",
  "pg_advisory_xact_lock_shared",
  "pg_try_advisory_xact_lock",
  "pg_try_advisory_xact_lock_shared",
  "pg_terminate_backend",
  "pg_cancel_backend",
  "set_config",
  "pg_reload_conf",
  "pg_rotate_logfile",
  "pg_promote",
]);

type ScanResult =
  | { ok: true; stripped: string; multiple: boolean }
  | { ok: false; reason: string };

/** Strips `--` and block comments. Dollar quotes, single quotes, and double quotes are opaque. `#` is not a comment. */
export function scanPostgresSql(sql: string): ScanResult {
  let result = "";
  let i = 0;
  let multiple = false;

  const startsDollar = (at: number): { tag: string; next: number } | null => {
    if (sql[at] !== "$") return null;
    let j = at + 1;
    if (sql[j] === "$") return { tag: "", next: j + 1 };
    if (!/[A-Za-z_]/.test(sql[j] || "")) return null;
    while (j < sql.length && /[A-Za-z0-9_]/.test(sql[j])) j++;
    if (sql[j] !== "$") return null;
    return { tag: sql.slice(at + 1, j), next: j + 1 };
  };

  while (i < sql.length) {
    const char = sql[i];
    const next = sql[i + 1] || "";

    if (char === "-" && next === "-") {
      i += 2;
      while (i < sql.length && sql[i] !== "\n" && sql[i] !== "\r") i++;
      continue;
    }
    if (char === "/" && next === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      if (i >= sql.length) return { ok: false, reason: "Unclosed block comment" };
      i += 2;
      continue;
    }

    const dollar = startsDollar(i);
    if (dollar) {
      const closer = `$${dollar.tag}$`;
      const end = sql.indexOf(closer, dollar.next);
      if (end === -1) return { ok: false, reason: "Unclosed dollar quote" };
      result += sql.slice(i, end + closer.length);
      i = end + closer.length;
      continue;
    }

    if (char === "'") {
      result += char;
      i++;
      let closed = false;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          result += "''";
          i += 2;
          continue;
        }
        result += sql[i];
        if (sql[i] === "'") {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) return { ok: false, reason: "Unclosed string" };
      continue;
    }

    if (char === '"') {
      result += char;
      i++;
      while (i < sql.length) {
        result += sql[i];
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            result += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (char === ";") {
      if (sql.slice(i + 1).trim().length > 0) multiple = true;
      i++;
      continue;
    }

    result += char;
    i++;
  }

  return { ok: true, stripped: result.trim(), multiple };
}

function getFunctionName(node: any): string | null {
  if (!node || node.type !== "function") return null;
  const name = node.name;
  if (typeof name === "string") return name;
  if (Array.isArray(name?.name)) {
    const parts = name.name.map((part: any) => part?.value).filter(Boolean);
    if (parts.length > 0) return parts.join(".");
  }
  if (typeof name?.value === "string") return name.value;
  return null;
}

function isDangerous(name: string): boolean {
  const lower = name.toLowerCase();
  const last = lower.split(".").pop() ?? lower;
  return DANGEROUS_FUNCTIONS.has(lower) || DANGEROUS_FUNCTIONS.has(last);
}

function walkAst(node: any, visitor: (node: any) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visitor);
    return;
  }
  visitor(node);
  for (const key of Object.keys(node)) walkAst(node[key], visitor);
}

function validateLimitNode(limitNode: any, maxRows: number, maxOffset: number): { ok: true } | { ok: false; reason: string } {
  const values = limitNode?.value;
  if (!Array.isArray(values) || values.length === 0) return { ok: true };
  if (values.length > 2) return { ok: false, reason: "Invalid or unsupported LIMIT clause" };
  const nums = values.map((item: any) => {
    if (!item || item.type !== "number" || typeof item.value !== "number") return null;
    return item.value;
  });
  if (nums.some((value) => value === null)) {
    return { ok: false, reason: "LIMIT and OFFSET must be literal numbers" };
  }
  const sep = String(limitNode.seperator || "").toLowerCase().trim();
  const limitVal = nums[0] as number;
  const offsetVal = nums.length === 2 ? (nums[1] as number) : null;
  if (sep !== "" && sep !== "offset") return { ok: false, reason: "Invalid or unsupported LIMIT clause" };
  if (limitVal < 0 || !Number.isInteger(limitVal)) return { ok: false, reason: "LIMIT must be a non-negative integer" };
  if (limitVal > maxRows) {
    return { ok: false, reason: `Requested limit ${limitVal} exceeds maximum allowed rows (${maxRows})` };
  }
  if (offsetVal !== null) {
    if (offsetVal < 0 || !Number.isInteger(offsetVal)) return { ok: false, reason: "OFFSET must be a non-negative integer" };
    if (offsetVal > maxOffset) {
      return { ok: false, reason: `Requested offset ${offsetVal} exceeds maximum allowed offset (${maxOffset})` };
    }
  }
  return { ok: true };
}

function applyLimits(ast: any, maxRows: number, maxOffset: number): { ok: true } | { ok: false; reason: string } {
  let current = ast;
  while (current) {
    if (current.type !== "select") return { ok: false, reason: "Only SELECT statements are allowed" };
    const check = validateLimitNode(current.limit, maxRows, maxOffset);
    if (check.ok === false) return check;
    current = current._next;
  }
  if (ast._next) {
    const outer = validateLimitNode(ast._limit, maxRows, maxOffset);
    if (outer.ok === false) return outer;
    if (!ast._limit?.value?.length) {
      ast._limit = { seperator: "", value: [{ type: "number", value: maxRows }] };
    }
  } else if (!ast.limit?.value?.length) {
    ast.limit = { seperator: "", value: [{ type: "number", value: maxRows }] };
  }
  return { ok: true };
}

export function validatePostgresSelectQuery(
  sql: string,
  maxLength: number,
  maxRows: number,
  maxOffset: number = 100000
): ValidateSelectQueryResult {
  if (sql.length > maxLength) {
    return { ok: false, reason: `SQL query exceeds maximum length of ${maxLength} bytes` };
  }
  if (/[\0\x1a]/.test(sql)) {
    return { ok: false, reason: "SQL contains invalid control characters" };
  }

  const scanned = scanPostgresSql(sql);
  if (scanned.ok === false) return scanned;
  if (!scanned.stripped) return { ok: false, reason: "SQL query cannot be empty" };
  if (scanned.multiple) return { ok: false, reason: "Multiple statements are not allowed" };

  let ast: any;
  try {
    ast = parser.astify(scanned.stripped);
  } catch {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }
  if (!ast) return { ok: false, reason: "Invalid or unsupported SQL" };
  if (Array.isArray(ast)) {
    if (ast.length !== 1) return { ok: false, reason: "Multiple statements are not allowed" };
    ast = ast[0];
  }
  if (ast.type !== "select") return { ok: false, reason: "Only SELECT statements are allowed" };
  if (ast.into?.position) return { ok: false, reason: "SELECT INTO is not allowed" };

  let violation = "";
  walkAst(ast, (node) => {
    if (violation) return;
    const func = getFunctionName(node);
    if (func && isDangerous(func)) violation = `Function ${func.toUpperCase()} is not allowed`;
  });
  if (violation) return { ok: false, reason: violation };

  const cteNames = new Set<string>();
  walkAst(ast, (node) => {
    if (!node.with) return;
    const withList = Array.isArray(node.with) ? node.with : [node.with];
    for (const item of withList) {
      if (!item?.name) continue;
      if (typeof item.name === "string") cteNames.add(item.name);
      else if (item.name.value) cteNames.add(item.name.value);
    }
  });

  let tableEntries: string[] = [];
  try {
    tableEntries = parser.tableList(scanned.stripped);
  } catch {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }
  for (const entry of tableEntries) {
    const parts = entry.split("::");
    if (parts.length < 3) return { ok: false, reason: "Malformed table reference in query parser" };
    const schemaName = parts[1] === "null" ? null : parts[1];
    const tableName = parts[2];
    if (cteNames.has(tableName)) continue;
    if (!schemaName) {
      return { ok: false, reason: "All table references must be fully qualified (schema.table)" };
    }
    if (validateDatabaseName(schemaName) || tableName.length > NAME_MAX || !NAME_RE.test(tableName)) {
      return { ok: false, reason: "All table references must be fully qualified (schema.table)" };
    }
  }

  const limited = applyLimits(ast, maxRows, maxOffset);
  if (limited.ok === false) return limited;

  try {
    return { ok: true, normalisedSql: parser.sqlify(ast) };
  } catch {
    return { ok: false, reason: "Failed to normalise SQL query" };
  }
}

export interface PostgresExplainSummary {
  estimatedRows: number;
  hasFullScan: boolean;
}

/** Reads `EXPLAIN (FORMAT JSON)` rows. Uses the maximum `Plan Rows` and treats `Seq Scan` as a full scan. */
export function readPostgresExplain(planRows: unknown[]): PostgresExplainSummary {
  const first = planRows?.[0] as any;
  let queryPlan = first?.["QUERY PLAN"];
  if (typeof queryPlan === "string") {
    try {
      queryPlan = JSON.parse(queryPlan);
    } catch {
      queryPlan = undefined;
    }
  }
  const root = queryPlan?.[0]?.Plan ?? first?.Plan;
  let estimatedRows = 0;
  let hasFullScan = false;
  const walk = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (String(node["Node Type"] || "") === "Seq Scan") hasFullScan = true;
    const rows = Number(node["Plan Rows"] || 0);
    if (Number.isFinite(rows) && rows > estimatedRows) estimatedRows = rows;
    for (const child of node.Plans || []) walk(child);
  };
  walk(root);
  return { estimatedRows, hasFullScan };
}
