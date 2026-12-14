import {
  ErrorCode,
  McpError,
  type CallToolRequest,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { getPool, listProfiles } from "./pool.js";
import { ConnectionConfigError, UnknownProfileError } from "./config.js";
import { parseQualifiedTable, validateSchemaName } from "./validation.js";
import { validateSelectQuery } from "./query-validation.js";
import { readPostgresExplain, validatePostgresSelectQuery } from "./postgres-query-validation.js";

/** Every tool returns a single text block; `isError` marks the sanitised database-error response. */
type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

/** A tool as rosql defines it. `summary` is the one-line text the CLI help shows; clients get the rest. */
export interface RosqlTool {
  name: string;
  summary: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, { type: "string"; description: string }>;
    required?: string[];
    additionalProperties: false;
  };
}

const PROFILE_ARGUMENT = {
  type: "string" as const,
  description: "Profile name from list_profiles. Omit it to use the default profile.",
};

/** The source of every tool name, argument, and description. The CLI builds its commands from this list. */
export const TOOLS: RosqlTool[] = [
  {
    name: "list_profiles",
    summary: "List the configured profiles",
    description:
      "List the configured profiles. Returns JSON: [{ name, title, description, dialect, host, default }]. " +
      "Pass a name as the profile argument of the other tools; default: true marks the profile used when profile is omitted. " +
      "Never returns a password, user, port, or database, and does not connect to a database.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_schemas",
    summary: "List the schemas",
    description:
      "List the schemas: the databases on a MySQL profile, the schemas on a Postgres profile. " +
      "System schemas are left out. Returns JSON: [{ name }].",
    inputSchema: { type: "object", properties: { profile: PROFILE_ARGUMENT }, additionalProperties: false },
  },
  {
    name: "list_tables",
    summary: "List the tables and views in a schema",
    description:
      "List the tables and views in one schema. Returns JSON: [{ name, type }]. " +
      "type is table, view, materialized_view, or foreign_table; the last two occur only on Postgres. " +
      "An unknown schema is an error.",
    inputSchema: {
      type: "object",
      properties: {
        profile: PROFILE_ARGUMENT,
        schema: { type: "string", description: "Schema name: a MySQL database or a Postgres schema" },
      },
      required: ["schema"],
      additionalProperties: false,
    },
  },
  {
    name: "describe_table",
    summary: "Describe a table's columns, keys, and indexes",
    description:
      "Describe one table or view. Returns JSON: { schema, table, columns: [{ name, type, nullable, default, comment }], " +
      "primary_key: [column], indexes: [{ name, columns, unique }], foreign_keys: [{ name, columns, references: { table, columns } }] }. " +
      "type is the dialect's own type text. indexes leaves out the primary key's index. " +
      "Use the primary key and indexes to write a query that run_query accepts.",
    inputSchema: {
      type: "object",
      properties: {
        profile: PROFILE_ARGUMENT,
        table: { type: "string", description: "schema.table" },
      },
      required: ["table"],
      additionalProperties: false,
    },
  },
  {
    name: "run_query",
    summary: "Run one read-only SELECT",
    description:
      "Run one read-only SELECT. Write every table as schema.table; on MySQL the schema is the database. " +
      "The server EXPLAINs the query first. A full table scan, or a plan estimated to examine more rows than the profile's max_explain_rows, " +
      "is rejected unless the profile sets explain_mode = warn, so filter on primary key or indexed columns from describe_table. " +
      "Returns JSON: { rows, meta: { rowCount, truncated, columns, explain } }. " +
      "Check meta.truncated before treating rows as complete; meta.columns names the columns when rows is empty.",
    inputSchema: {
      type: "object",
      properties: {
        profile: PROFILE_ARGUMENT,
        sql: { type: "string", description: "One SELECT with every table written schema.table" },
      },
      required: ["sql"],
      additionalProperties: false,
    },
  },
];

/** What clients receive from tools/list. */
export const TOOL_DEFINITIONS: Tool[] = TOOLS.map(({ summary: _summary, ...tool }) => tool);

/** Sent on initialize, so a client without the skill still knows how to use the tools. */
export const SERVER_INSTRUCTIONS = [
  "rosql gives read-only access to MySQL and Postgres.",
  "",
  "Words: a profile is a configured database login. A schema is a MySQL database or a Postgres schema. A table is always written schema.table.",
  "",
  "1. Call list_profiles. Pass a profile's name as the profile argument of the other tools, or omit it to use the profile marked default.",
  "2. Call list_schemas, then list_tables for a schema, then describe_table for a table.",
  "3. Call run_query with one SELECT, writing every table as schema.table.",
  "",
  "run_query EXPLAINs the query first. A full table scan, or a plan estimated to examine too many rows, is rejected unless the profile sets explain_mode = warn.",
  "Filter on the primary key or indexed columns that describe_table reports. Check meta.truncated before treating rows as complete.",
].join("\n");

type Db = ReturnType<typeof getPool>;

function jsonResult(value: unknown): ToolResult {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

/** MySQL may return information_schema text as a Buffer. */
function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return Buffer.isBuffer(value) ? value.toString("utf8") : String(value);
}

function stringArgument(args: Record<string, unknown> | undefined, name: string): string {
  const value = args?.[name];
  if (typeof value !== "string") throw new McpError(ErrorCode.InvalidParams, `${name} must be a string`);
  return value;
}

const MYSQL_SYSTEM_SCHEMAS = "('information_schema', 'mysql', 'performance_schema', 'sys')";

async function handleListSchemas(db: Db): Promise<ToolResult> {
  const sql = db.dialect === "postgres"
    ? `SELECT nspname AS name FROM pg_catalog.pg_namespace ` +
      `WHERE nspname NOT IN ('information_schema', 'pg_catalog') AND nspname !~ '^pg_(toast|temp)' ORDER BY 1`
    : `SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME NOT IN ${MYSQL_SYSTEM_SCHEMAS} ORDER BY 1`;
  const [rows] = await db.query(sql);
  return jsonResult(rows.map((row) => ({ name: text(row.name) })));
}

async function schemaExists(db: Db, schema: string): Promise<boolean> {
  const [rows] = db.dialect === "postgres"
    ? await db.query("SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = $1", [schema])
    : await db.query("SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?", [schema]);
  return rows.length > 0;
}

const MYSQL_TABLE_TYPES: Record<string, string> = { "BASE TABLE": "table", VIEW: "view", "SYSTEM VIEW": "view" };
const PG_TABLE_TYPES: Record<string, string> = { r: "table", p: "table", v: "view", m: "materialized_view", f: "foreign_table" };

async function handleListTables(db: Db, args: Record<string, unknown> | undefined): Promise<ToolResult> {
  const schema = stringArgument(args, "schema");
  const schemaErr = validateSchemaName(schema);
  if (schemaErr) throw new McpError(ErrorCode.InvalidParams, schemaErr);
  const [rows] = db.dialect === "postgres"
    ? await db.query(
      `SELECT c.relname AS name, c.relkind AS kind FROM pg_catalog.pg_class c ` +
      `JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace ` +
      `WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'f') ORDER BY 1`,
      [schema],
    )
    : await db.query(
      "SELECT TABLE_NAME AS name, TABLE_TYPE AS kind FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY 1",
      [schema],
    );
  if (rows.length === 0 && !(await schemaExists(db, schema))) {
    throw new McpError(ErrorCode.InvalidParams, `Unknown schema "${schema}"`);
  }
  const types = db.dialect === "postgres" ? PG_TABLE_TYPES : MYSQL_TABLE_TYPES;
  return jsonResult(rows.map((row) => {
    const kind = text(row.kind) ?? "";
    return { name: text(row.name), type: types[kind] ?? "table" };
  }));
}

interface Column { name: string; type: string; nullable: boolean; default: string | null; comment: string | null }
interface Index { name: string; columns: string[]; unique: boolean }
interface ForeignKey { name: string; columns: string[]; references: { table: string; columns: string[] } }
interface TableDescription {
  schema: string;
  table: string;
  columns: Column[];
  primary_key: string[];
  indexes: Index[];
  foreign_keys: ForeignKey[];
}

/** Adds a row to the entry named `name`, creating the entry on first sight. Rows arrive in key order. */
function groupBy<T>(rows: any[], key: (row: any) => string, make: (row: any) => T, add: (entry: T, row: any) => void): T[] {
  const entries = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    let entry = entries.get(id);
    if (!entry) {
      entry = make(row);
      entries.set(id, entry);
    }
    add(entry, row);
  }
  return [...entries.values()];
}

async function describeMysqlTable(db: Db, schema: string, table: string): Promise<TableDescription> {
  const params = [schema, table];
  const [columnRows] = await db.query(
    "SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS dflt, COLUMN_COMMENT AS comment " +
    "FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
    params,
  );
  const [indexRows] = await db.query(
    "SELECT INDEX_NAME AS name, NON_UNIQUE AS non_unique, COLUMN_NAME AS col, EXPRESSION AS expr " +
    "FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY INDEX_NAME, SEQ_IN_INDEX",
    params,
  );
  const [foreignRows] = await db.query(
    "SELECT CONSTRAINT_NAME AS name, COLUMN_NAME AS col, REFERENCED_TABLE_SCHEMA AS ref_schema, " +
    "REFERENCED_TABLE_NAME AS ref_table, REFERENCED_COLUMN_NAME AS ref_col " +
    "FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL " +
    "ORDER BY CONSTRAINT_NAME, ORDINAL_POSITION",
    params,
  );
  const indexes = groupBy<Index>(
    indexRows,
    (row) => text(row.name) ?? "",
    (row) => ({ name: text(row.name) ?? "", columns: [], unique: Number(row.non_unique) === 0 }),
    (entry, row) => entry.columns.push(text(row.col) ?? text(row.expr) ?? ""),
  );
  return {
    schema,
    table,
    columns: columnRows.map((row) => ({
      name: text(row.name) ?? "",
      type: text(row.type) ?? "",
      nullable: text(row.nullable) === "YES",
      default: text(row.dflt),
      comment: text(row.comment) || null,
    })),
    primary_key: indexes.find((index) => index.name === "PRIMARY")?.columns ?? [],
    indexes: indexes.filter((index) => index.name !== "PRIMARY"),
    foreign_keys: groupBy<ForeignKey>(
      foreignRows,
      (row) => text(row.name) ?? "",
      (row) => ({
        name: text(row.name) ?? "",
        columns: [],
        references: { table: `${text(row.ref_schema)}.${text(row.ref_table)}`, columns: [] },
      }),
      (entry, row) => {
        entry.columns.push(text(row.col) ?? "");
        entry.references.columns.push(text(row.ref_col) ?? "");
      },
    ),
  };
}

const PG_TABLE_JOIN =
  "FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace ";

async function describePostgresTable(db: Db, schema: string, table: string): Promise<TableDescription> {
  const params = [schema, table];
  const [columnRows] = await db.query(
    "SELECT a.attname AS name, pg_catalog.format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable, " +
    "pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS dflt, pg_catalog.col_description(c.oid, a.attnum) AS comment " +
    PG_TABLE_JOIN +
    "JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped " +
    "LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum " +
    "WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind IN ('r', 'p', 'v', 'm', 'f') ORDER BY a.attnum",
    params,
  );
  const [indexRows] = await db.query(
    "SELECT i.relname AS name, x.indisunique AS is_unique, x.indisprimary AS is_primary, " +
    "ARRAY(SELECT pg_catalog.pg_get_indexdef(x.indexrelid, k, true) FROM generate_series(1, x.indnkeyatts) AS k ORDER BY k) AS columns " +
    PG_TABLE_JOIN +
    "JOIN pg_catalog.pg_index x ON x.indrelid = c.oid JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid " +
    "WHERE n.nspname = $1 AND c.relname = $2 ORDER BY i.relname",
    params,
  );
  const columnNames = (key: string, rel: string) =>
    `ARRAY(SELECT a.attname::text FROM unnest(con.${key}) WITH ORDINALITY AS u(attnum, ord) ` +
    `JOIN pg_catalog.pg_attribute a ON a.attrelid = con.${rel} AND a.attnum = u.attnum ORDER BY u.ord)`;
  const [foreignRows] = await db.query(
    `SELECT con.conname AS name, ${columnNames("conkey", "conrelid")} AS columns, ` +
    `rn.nspname AS ref_schema, rc.relname AS ref_table, ${columnNames("confkey", "confrelid")} AS ref_columns ` +
    PG_TABLE_JOIN +
    "JOIN pg_catalog.pg_constraint con ON con.conrelid = c.oid " +
    "JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace " +
    "WHERE con.contype = 'f' AND n.nspname = $1 AND c.relname = $2 ORDER BY con.conname",
    params,
  );
  const primary = indexRows.find((row) => row.is_primary);
  return {
    schema,
    table,
    columns: columnRows.map((row) => ({
      name: String(row.name),
      type: String(row.type),
      nullable: Boolean(row.nullable),
      default: text(row.dflt),
      comment: text(row.comment),
    })),
    primary_key: primary ? (primary.columns as string[]) : [],
    indexes: indexRows
      .filter((row) => !row.is_primary)
      .map((row) => ({ name: String(row.name), columns: row.columns as string[], unique: Boolean(row.is_unique) })),
    foreign_keys: foreignRows.map((row) => ({
      name: String(row.name),
      columns: row.columns as string[],
      references: { table: `${row.ref_schema}.${row.ref_table}`, columns: row.ref_columns as string[] },
    })),
  };
}

async function handleDescribeTable(db: Db, args: Record<string, unknown> | undefined): Promise<ToolResult> {
  const name = stringArgument(args, "table");
  const parsed = parseQualifiedTable(name);
  if (typeof parsed === "string") throw new McpError(ErrorCode.InvalidParams, parsed);
  const description = db.dialect === "postgres"
    ? await describePostgresTable(db, parsed.schema, parsed.table)
    : await describeMysqlTable(db, parsed.schema, parsed.table);
  if (description.columns.length === 0) throw new McpError(ErrorCode.InvalidParams, `Unknown table "${name}"`);
  return jsonResult(description);
}

function renderSelectEnvelope(
  rows: any[],
  fields: any[] | undefined,
  maxRows: number,
  maxBytes: number,
  explain: {
    estimatedRowsExamined: number;
    hasFullTableScan: boolean;
    preflight: string;
    warnings: string[];
  }
): string {
  const columns = fields
    ? fields.map((field) => field.name)
    : (rows.length > 0 ? Object.keys(rows[0]) : []);

  let finalRows = [...rows];
  let truncated = false;
  let truncatedReason: "row_limit" | "byte_limit" | undefined;
  if (finalRows.length >= maxRows) {
    truncated = true;
    truncatedReason = "row_limit";
  }

  const buildEnvelope = (rList: any[], isTrunc: boolean, trReason: typeof truncatedReason) =>
    JSON.stringify({
      rows: rList,
      meta: {
        rowCount: rList.length,
        truncated: isTrunc,
        ...(trReason ? { truncatedReason: trReason } : {}),
        columns,
        explain: {
          estimatedRowsExamined: explain.estimatedRowsExamined,
          hasFullTableScan: explain.hasFullTableScan,
          preflight: explain.preflight,
          ...(explain.warnings.length > 0 ? { warnings: explain.warnings } : {}),
        },
      },
    });
  const envelopeBytes = (value: string) => Buffer.byteLength(value, "utf8");
  let envelopeStr = buildEnvelope(finalRows, truncated, truncatedReason);

  if (envelopeBytes(envelopeStr) > maxBytes) {
    truncated = true;
    truncatedReason = "byte_limit";
    let low = 0;
    let high = finalRows.length;
    let bestRows: any[] = [];
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const currentSlice = finalRows.slice(0, mid);
      const currentStr = buildEnvelope(currentSlice, true, "byte_limit");
      if (envelopeBytes(currentStr) <= maxBytes) {
        bestRows = currentSlice;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    finalRows = bestRows;
    envelopeStr = buildEnvelope(finalRows, true, "byte_limit");
    const finalEnvelopeBytes = envelopeBytes(envelopeStr);
    if (finalEnvelopeBytes > maxBytes) {
      throw new McpError(
        ErrorCode.InternalError,
        `Response metadata size (${finalEnvelopeBytes} bytes) exceeds maximum allowed size of ${maxBytes} bytes`
      );
    }
  }
  return envelopeStr;
}

async function runPostgresSelect(
  db: Db,
  sql: string,
  limits: {
    maxRows: number;
    timeoutMs: number;
    maxBytes: number;
    maxLength: number;
    maxExplainRows: number;
    explainMode: "reject" | "warn";
    maxOffset: number;
  }
) {
  const valResult = validatePostgresSelectQuery(sql, limits.maxLength, limits.maxRows, limits.maxOffset);
  if (valResult.ok === false) throw new McpError(ErrorCode.InvalidParams, valResult.reason);

  const connection = await db.getConnection();
  try {
    await connection.query("BEGIN READ ONLY");
    await connection.query(`SET LOCAL statement_timeout = ${limits.timeoutMs}`);

    let totalRows = 0;
    let hasFullScan = false;
    let preflightStatus = "ok";
    const warnings: string[] = [];
    // A failed EXPLAIN aborts the transaction. The savepoint lets warn mode roll back to it and still run the SELECT.
    await connection.query("SAVEPOINT rosql_preflight");
    try {
      const [planRows] = await connection.query(`EXPLAIN (FORMAT JSON) ${valResult.normalisedSql}`);
      const summary = readPostgresExplain(planRows);
      totalRows = summary.estimatedRows;
      hasFullScan = summary.hasFullScan;
      if (totalRows > limits.maxExplainRows) {
        if (limits.explainMode === "reject") {
          throw new McpError(
            ErrorCode.InvalidParams,
            `Query is estimated to examine ${totalRows} rows, which exceeds the limit of ${limits.maxExplainRows}`
          );
        }
        preflightStatus = "warning";
        warnings.push(`estimated rows examined (${totalRows}) exceeds cap (${limits.maxExplainRows})`);
      }
      if (hasFullScan) {
        if (limits.explainMode === "reject") {
          throw new McpError(
            ErrorCode.InvalidParams,
            "Query requires a full table scan, which is not allowed under the current security policy"
          );
        }
        preflightStatus = "warning";
        warnings.push("full table scan detected");
      }
    } catch (explainErr: unknown) {
      if (explainErr instanceof McpError) throw explainErr;
      if (limits.explainMode === "reject") {
        console.error("EXPLAIN preflight failed:", explainErr instanceof Error ? explainErr.message : String(explainErr));
        throw new McpError(ErrorCode.InvalidParams, "Preflight EXPLAIN failed");
      }
      await connection.query("ROLLBACK TO SAVEPOINT rosql_preflight");
      preflightStatus = "warning";
      warnings.push("preflight explain failed");
    }

    const [rows, fields] = await connection.query(valResult.normalisedSql);
    const envelopeStr = renderSelectEnvelope(rows as any[], fields as any[] | undefined, limits.maxRows, limits.maxBytes, {
      estimatedRowsExamined: totalRows,
      hasFullTableScan: hasFullScan,
      preflight: preflightStatus,
      warnings,
    });
    await connection.query("COMMIT");
    return { content: [{ type: "text" as const, text: envelopeStr }] };
  } catch (txnErr) {
    try {
      await connection.query("ROLLBACK");
    } catch (_) {}
    throw txnErr;
  } finally {
    connection.release();
  }
}

async function handleRunQuery(db: Db, args: Record<string, unknown> | undefined): Promise<ToolResult> {
  const sql = args?.sql;
  if (typeof sql !== "string") {
    throw new McpError(ErrorCode.InvalidParams, "sql must be a string");
  }

  const {
    maxRows,
    timeoutMs,
    maxBytes,
    maxLength,
    maxExplainRows,
    explainMode,
    maxOffset,
  } = db.limits;

  if (db.dialect === "postgres") {
    return runPostgresSelect(db, sql, {
      maxRows,
      timeoutMs,
      maxBytes,
      maxLength,
      maxExplainRows,
      explainMode,
      maxOffset,
    });
  }

  const valResult = validateSelectQuery(sql, maxLength, maxRows, maxOffset);
  if (valResult.ok === false) {
    throw new McpError(ErrorCode.InvalidParams, valResult.reason);
  }

  const normalisedSql = valResult.normalisedSql;
  const connection = await db.getConnection();

  try {
    // Layer 2 - Session Read-Only
    await connection.query("SET SESSION transaction_read_only = 1");
    await connection.query("START TRANSACTION READ ONLY");

    let totalRows = 0;
    let hasFullScan = false;
    let preflightStatus = "ok";
    const warnings: string[] = [];

    try {
      // Layer 2b - EXPLAIN Preflight
      const [planRows] = await connection.query({
        sql: `EXPLAIN ${normalisedSql}`,
        timeout: timeoutMs,
      });
      const plan = planRows as any[];
      totalRows = plan.reduce((sum, row) => sum + Number(row.rows || 0), 0);
      hasFullScan = plan.some((row) => String(row.type).toUpperCase() === "ALL");

      if (totalRows > maxExplainRows) {
        if (explainMode === "reject") {
          throw new McpError(
            ErrorCode.InvalidParams,
            `Query is estimated to examine ${totalRows} rows, which exceeds the limit of ${maxExplainRows}`
          );
        } else {
          preflightStatus = "warning";
          warnings.push(`estimated rows examined (${totalRows}) exceeds cap (${maxExplainRows})`);
        }
      }

      if (hasFullScan) {
        if (explainMode === "reject") {
          throw new McpError(
            ErrorCode.InvalidParams,
            "Query requires a full table scan, which is not allowed under the current security policy"
          );
        } else {
          preflightStatus = "warning";
          warnings.push("full table scan detected");
        }
      }
    } catch (explainErr: any) {
      if (explainErr instanceof McpError) throw explainErr;
      if (explainMode === "reject") {
        console.error("EXPLAIN preflight failed:", explainErr instanceof Error ? explainErr.message : String(explainErr));
        throw new McpError(ErrorCode.InvalidParams, "Preflight EXPLAIN failed");
      } else {
        preflightStatus = "warning";
        warnings.push("preflight explain failed");
      }
    }

    // Execute SELECT
    const [rows, fields] = await connection.query({
      sql: normalisedSql,
      timeout: timeoutMs,
    });

    const envelopeStr = renderSelectEnvelope(rows as any[], fields as any[] | undefined, maxRows, maxBytes, {
      estimatedRowsExamined: totalRows,
      hasFullTableScan: hasFullScan,
      preflight: preflightStatus,
      warnings,
    });

    // Commit transaction
    await connection.query("COMMIT");

    return {
      content: [{ type: "text" as const, text: envelopeStr }],
    };
  } catch (txnErr) {
    try {
      await connection.query("ROLLBACK");
    } catch (_) {}
    throw txnErr;
  } finally {
    try {
      await connection.query("SET SESSION transaction_read_only = 0");
    } catch (_) {}
    connection.release();
  }
}

/** A missing or invalid config file, or an unknown profile name, is the caller's parameter error. */
function withConfigErrors<T>(read: () => T): T {
  try {
    return read();
  } catch (error: unknown) {
    if (error instanceof ConnectionConfigError || error instanceof UnknownProfileError) {
      throw new McpError(ErrorCode.InvalidParams, error.message);
    }
    throw error;
  }
}

/** Rejects any argument the tool's input schema does not list, so a typo or an old name never falls back to a default. */
function checkArguments(tool: RosqlTool, args: Record<string, unknown> | undefined) {
  for (const key of Object.keys(args ?? {})) {
    if (Object.prototype.hasOwnProperty.call(tool.inputSchema.properties, key)) continue;
    if (key === "connection") {
      throw new McpError(ErrorCode.InvalidParams, "Unknown argument connection. Use profile to choose a profile");
    }
    throw new McpError(ErrorCode.InvalidParams, `Unknown argument ${key} for ${tool.name}`);
  }
}

function poolFor(args: Record<string, unknown> | undefined): Db {
  const raw = args?.profile;
  if (raw !== undefined && typeof raw !== "string") {
    throw new McpError(ErrorCode.InvalidParams, "profile must be a string");
  }
  return withConfigErrors(() => getPool(raw));
}

export async function handleCallTool(request: CallToolRequest): Promise<ToolResult> {
  const { name, arguments: args } = request.params;
  const tool = TOOLS.find((item) => item.name === name);
  if (!tool) throw new McpError(ErrorCode.MethodNotFound, `Unknown tool ${name}`);
  checkArguments(tool, args);
  try {
    // list_profiles reads the config only: no pool.
    if (name === "list_profiles") return jsonResult(withConfigErrors(listProfiles));
    const db = poolFor(args);
    switch (name) {
      case "list_schemas":
        return await handleListSchemas(db);
      case "list_tables":
        return await handleListTables(db, args);
      case "describe_table":
        return await handleDescribeTable(db, args);
      default:
        return await handleRunQuery(db, args);
    }
  } catch (error: unknown) {
    if (error instanceof McpError) throw error;
    console.error("Database error:", error instanceof Error ? error.message : String(error));
    return {
      content: [{ type: "text" as const, text: "An internal database error occurred" }],
      isError: true,
    };
  }
}
