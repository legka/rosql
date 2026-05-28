import fs from "fs";
import os from "os";
import path from "path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolRequest,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";
import {
  getPool,
  shutdown,
  parseQueryMaxRows,
  parseQueryTimeoutMs,
  parseQueryMaxBytes,
  parseQueryMaxLength,
  parseQueryMaxExplainRows,
  parseQueryExplainMode,
  parseQueryMaxOffset,
} from "./pool.js";
import { validateDatabaseName, validateTableName, quoteIdentifier } from "./validation.js";
import { validateSelectQuery } from "./query-validation.js";


const mcpServer = new Server(
  {
    name: "mysql-mcp-server",
    version: "2.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

mcpServer.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "show_databases",
      description: "List all databases on the MySQL server",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "show_tables",
      description: "List all tables in a specific database",
      inputSchema: {
        type: "object",
        properties: {
          database: { type: "string", description: "The database name" },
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
          table: { type: "string", description: "The table name (supports database.table format)" },
        },
        required: ["table"],
      },
    },
    {
      name: "run_select_query",
      description: "Run a read-only SELECT query. Single statement only; all tables must be database.table. Returns JSON: { rows: Row[], meta: { rowCount, truncated, columns, explain } }. Check meta.truncated before treating results as complete; use meta.columns when rows is empty.",
      inputSchema: {
        type: "object",
        properties: {
          sql: { type: "string", description: "A single SELECT statement; all table references must be database.table" },
        },
        required: ["sql"],
      },
    },
  ],
}));

export async function handleCallTool(request: CallToolRequest) {
  try {
    const db = getPool();
    switch (request.params.name) {
      case "show_databases": {
        const [rows] = await db.query("SHOW DATABASES");
        return {
          content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
        };
      }
      case "show_tables": {
        const database = request.params.arguments?.database;
        if (typeof database !== "string") throw new McpError(ErrorCode.InvalidParams, "database must be a string");
        const dbErr = validateDatabaseName(database);
        if (dbErr) throw new McpError(ErrorCode.InvalidParams, dbErr);
        const [rows] = await db.query(`SHOW TABLES FROM ${db.escapeId(database)}`);
        return {
          content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
        };
      }
      case "show_create_table": {
        const table = request.params.arguments?.table;
        if (typeof table !== "string") throw new McpError(ErrorCode.InvalidParams, "table must be a string");
        const tblErr = validateTableName(table);
        if (tblErr) throw new McpError(ErrorCode.InvalidParams, tblErr);
        const quoted = quoteIdentifier(table);
        const [rows] = await db.query(`SHOW CREATE TABLE ${quoted}`);
        return {
          content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
        };
      }
      case "run_select_query": {
        const sql = request.params.arguments?.sql;
        if (typeof sql !== "string") {
          throw new McpError(ErrorCode.InvalidParams, "sql must be a string");
        }

        const maxRows = parseQueryMaxRows(process.env.MYSQL_QUERY_MAX_ROWS);
        const timeoutMs = parseQueryTimeoutMs(process.env.MYSQL_QUERY_TIMEOUT_MS);
        const maxBytes = parseQueryMaxBytes(process.env.MYSQL_QUERY_MAX_BYTES);
        const maxLength = parseQueryMaxLength(process.env.MYSQL_QUERY_MAX_LENGTH);
        const maxExplainRows = parseQueryMaxExplainRows(process.env.MYSQL_QUERY_MAX_EXPLAIN_ROWS);
        const explainMode = parseQueryExplainMode(process.env.MYSQL_QUERY_EXPLAIN_MODE);
        const maxOffset = parseQueryMaxOffset(process.env.MYSQL_QUERY_MAX_OFFSET);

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
            // Layer 2b - EXPLAIN Preflight (heuristic guard to prevent extremely heavy scans / accidental DOS)
            // Note: Tabular EXPLAIN is heuristic; summing 'rows' and checking 'type = ALL' can both
            // over- and under-estimate actual query costs, but serves as a simple best-effort safeguard.
            const [planRows] = await connection.query({
              sql: `EXPLAIN ${normalisedSql}`,
              timeout: timeoutMs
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
            timeout: timeoutMs
          });

          // Build columns list
          const columns = fields
            ? (fields as any[]).map((f) => f.name)
            : ((rows as any[]).length > 0 ? Object.keys((rows as any[])[0]) : []);

          let finalRows = [...(rows as any[])];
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
                  estimatedRowsExamined: totalRows,
                  hasFullTableScan: hasFullScan,
                  preflight: preflightStatus,
                  ...(warnings.length > 0 ? { warnings } : {})
                }
              }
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

          // Commit transaction
          await connection.query("COMMIT");

          return {
            content: [{ type: "text", text: envelopeStr }]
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
      default:
        throw new McpError(ErrorCode.MethodNotFound, "Unknown tool");
    }
  } catch (error: unknown) {
    if (error instanceof McpError) throw error;
    console.error("Database error:", error instanceof Error ? error.message : String(error));
    return {
      content: [{ type: "text", text: "An internal database error occurred" }],
      isError: true,
    };
  }
}

mcpServer.setRequestHandler(CallToolRequestSchema, handleCallTool);

async function main() {
  let envFile = process.env.MYSQL_ENV;
  if (!envFile) {
    const newEnvFile = path.join(os.homedir(), ".mysql-mcp-server", ".env");
    const oldEnvFile = path.join(os.homedir(), ".mysql-schema-mcp-server", ".env");
    if (!fs.existsSync(newEnvFile) && fs.existsSync(oldEnvFile)) {
      envFile = oldEnvFile;
      console.error(
        `WARNING: Using deprecated config file path ${oldEnvFile}.\n` +
        `Please move your configuration file to ${newEnvFile}.`
      );
    } else {
      envFile = newEnvFile;
    }
  }
  dotenv.config({ path: envFile });
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  console.error("MySQL MCP Server running on stdio");
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

if (process.env.NODE_ENV !== "test") {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
