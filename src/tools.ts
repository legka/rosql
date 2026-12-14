import {
  ErrorCode,
  McpError,
  type CallToolRequest,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { getPool, listProfiles } from "./pool.js";
import { ConnectionConfigError, UnknownConnectionError } from "./config.js";
import { validateDatabaseName, validateTableName, quoteIdentifier } from "./validation.js";
import { validateSelectQuery } from "./query-validation.js";
import { readPostgresExplain, validatePostgresSelectQuery } from "./postgres-query-validation.js";

/** Every tool returns a single text block; `isError` marks the sanitised database-error response. */
type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

export const TOOL_DEFINITIONS: Tool[] = [
  {
    name: "list_profiles",
    description: "List the configured connection profiles. Returns JSON: [{ name, title, description, dialect, host, default }]. Pass a name as the connection argument of the other tools; default: true marks the profile used when connection is omitted. Never returns a password. Opens no database connection.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "show_databases",
    description: "List databases on a MySQL connection, or schemas on a Postgres connection",
    inputSchema: {
      type: "object",
      properties: {
        connection: { type: "string", description: "Connection profile name, as listed by list_profiles. Omit to use the default profile." },
      },
    },
  },
  {
    name: "show_tables",
    description: "List all tables in a specific database",
    inputSchema: {
      type: "object",
      properties: {
        connection: { type: "string", description: "Connection profile name, as listed by list_profiles. Omit to use the default profile." },
        database: { type: "string", description: "MySQL database name, or Postgres schema name" },
      },
      required: ["database"],
    },
  },
  {
    name: "show_create_table",
    description: "Show the CREATE TABLE statement for a specific table",
    inputSchema: {
      type: "object",
      properties: {
        connection: { type: "string", description: "Connection profile name, as listed by list_profiles. Omit to use the default profile." },
        table: { type: "string", description: "Table name. MySQL accepts table or database.table. Postgres requires schema.table" },
      },
      required: ["table"],
    },
  },
  {
    name: "run_select_query",
    description: "Run a read-only SELECT query. Single statement only. MySQL tables must be database.table. Postgres tables must be schema.table. Returns JSON: { rows: Row[], meta: { rowCount, truncated, columns, explain } }. Check meta.truncated before treating results as complete; use meta.columns when rows is empty.",
    inputSchema: {
      type: "object",
      properties: {
        connection: { type: "string", description: "Connection profile name, as listed by list_profiles. Omit to use the default profile." },
        sql: { type: "string", description: "A single SELECT. MySQL: database.table. Postgres: schema.table" },
      },
      required: ["sql"],
    },
  },
];

async function handleShowDatabases(db: ReturnType<typeof getPool>) {
  const sql = db.dialect === "postgres"
    ? `SELECT nspname AS "schema" FROM pg_catalog.pg_namespace WHERE nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%' ORDER BY 1`
    : "SHOW DATABASES";
  const [rows] = await db.query(sql);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(rows, null, 2) }],
  };
}

async function handleShowTables(db: ReturnType<typeof getPool>, args: Record<string, unknown> | undefined) {
  const database = args?.database;
  if (typeof database !== "string") throw new McpError(ErrorCode.InvalidParams, "database must be a string");
  const dbErr = validateDatabaseName(database);
  if (dbErr) throw new McpError(ErrorCode.InvalidParams, dbErr);
  const sql = db.dialect === "postgres"
    ? `SELECT c.relname AS table_name FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'f') ORDER BY 1`
    : `SHOW TABLES FROM ${db.escapeId(database)}`;
  const [rows] = await db.query(sql, db.dialect === "postgres" ? [database] : undefined);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(rows, null, 2) }],
  };
}

async function handleShowCreateTable(db: ReturnType<typeof getPool>, args: Record<string, unknown> | undefined) {
  const table = args?.table;
  if (typeof table !== "string") throw new McpError(ErrorCode.InvalidParams, "table must be a string");
  const tblErr = validateTableName(table);
  if (tblErr) throw new McpError(ErrorCode.InvalidParams, tblErr);
  if (db.dialect === "postgres") {
    const parts = table.split(".");
    if (parts.length !== 2) {
      throw new McpError(ErrorCode.InvalidParams, "Postgres table must be schema.table");
    }
    const [schema, relation] = parts;
    const [rows] = await db.query(
      `SELECT c.relname AS "Table", ` +
      `'CREATE TABLE ' || quote_ident(n.nspname) || '.' || quote_ident(c.relname) || ' (' || ` +
      `COALESCE((SELECT string_agg(quote_ident(a.attname) || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END, ', ' ORDER BY a.attnum) FROM pg_catalog.pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped), '') || ` +
      `COALESCE((SELECT ', ' || string_agg(pg_catalog.pg_get_constraintdef(con.oid), ', ' ORDER BY con.conname) FROM pg_catalog.pg_constraint con WHERE con.conrelid = c.oid), '') || ` +
      `');' AS "Create Table" ` +
      `FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace ` +
      `WHERE n.nspname = $1 AND c.relname = $2`,
      [schema, relation],
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(rows, null, 2) }],
    };
  }
  const quoted = quoteIdentifier(table);
  const [rows] = await db.query(`SHOW CREATE TABLE ${quoted}`);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(rows, null, 2) }],
  };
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
  db: ReturnType<typeof getPool>,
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

async function handleRunSelectQuery(db: ReturnType<typeof getPool>, args: Record<string, unknown> | undefined) {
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

function poolFor(args: Record<string, unknown> | undefined) {
  const raw = args?.connection;
  if (raw !== undefined && typeof raw !== "string") {
    throw new McpError(ErrorCode.InvalidParams, "connection must be a string");
  }
  return withConfigErrors(() => getPool(raw));
}

/** A missing or invalid config file, or an unknown profile name, is the caller's parameter error. */
function withConfigErrors<T>(read: () => T): T {
  try {
    return read();
  } catch (error: unknown) {
    if (error instanceof ConnectionConfigError || error instanceof UnknownConnectionError) {
      throw new McpError(ErrorCode.InvalidParams, error.message);
    }
    throw error;
  }
}

function handleListProfiles(): ToolResult {
  const profiles = withConfigErrors(listProfiles);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(profiles, null, 2) }],
  };
}

export async function handleCallTool(request: CallToolRequest): Promise<ToolResult> {
  try {
    // Before poolFor: list_profiles opens no pool and ignores `connection`.
    if (request.params.name === "list_profiles") return handleListProfiles();
    const db = poolFor(request.params.arguments);
    switch (request.params.name) {
      case "show_databases":
        return await handleShowDatabases(db);
      case "show_tables":
        return await handleShowTables(db, request.params.arguments);
      case "show_create_table":
        return await handleShowCreateTable(db, request.params.arguments);
      case "run_select_query":
        return await handleRunSelectQuery(db, request.params.arguments);
      default:
        throw new McpError(ErrorCode.MethodNotFound, "Unknown tool");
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
