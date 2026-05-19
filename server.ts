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
import mysql from "mysql2/promise";
import dotenv from "dotenv";

const envFile = process.env.MYSQL_ENV || path.join(os.homedir(), ".mysql-schema-mcp-server", ".env");
dotenv.config({ path: envFile });

const IDLE_MAX = 86_400_000; // 24 h in ms
const CONNECTION_LIMIT_MAX = 100;
const idleTimeoutMs = Math.min(parseIdleTimeout(process.env.MYSQL_IDLE_TIMEOUT_MS), IDLE_MAX);

let pool: mysql.Pool | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let poolGeneration = 0;
let shuttingDown = false;

export function getPoolStatus(): { active: boolean; generation: number } {
  return { active: pool !== null, generation: poolGeneration };
}

/** Resets the idle-close timer; uses poolGeneration to prevent stale callbacks from closing a newer pool. */
export function scheduleIdleClose() {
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
  }, idleTimeoutMs);
}

export function buildSslConfig(): object | undefined {
  if (process.env.MYSQL_SSL !== "true") return undefined;
  const caPath = process.env.MYSQL_SSL_CA;
  const rejectUnauthorized = process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== "false";
  if (!caPath && rejectUnauthorized) {
    console.error(
      "MYSQL_SSL=true without MYSQL_SSL_CA: wire is encrypted but server certificate is NOT verified"
    );
  }
  return {
    ca: caPath ? fs.readFileSync(caPath) : undefined,
    rejectUnauthorized,
  };
}

/** Returns the singleton pool, creating it on first call and incrementing poolGeneration; arms the idle-close timer on every call. */
export function getPool(): mysql.Pool {
  if (!pool) {
    const connectionLimit = parseConnectionLimit(process.env.MYSQL_CONNECTION_LIMIT);
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST || "localhost",
      port: Number(process.env.MYSQL_PORT) || 3306,
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      connectionLimit,
      ssl: buildSslConfig(),
    });
    poolGeneration++;
  }
  scheduleIdleClose();
  return pool;
}

const NAME_RE = /^[a-zA-Z0-9_]+$/;
const TABLE_RE = /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)?$/;
const NAME_MAX = 64;
const TABLE_MAX = 128;

export function validateDatabaseName(name: string): string | null {
  if (!name) return "Database name required";
  if (name.length > NAME_MAX) return "Database name too long";
  if (!NAME_RE.test(name)) return "Invalid database name";
  return null;
}

export function validateTableName(name: string): string | null {
  if (!name) return "Table name required";
  if (name.length > TABLE_MAX) return "Table name too long";
  if (!TABLE_RE.test(name)) return "Invalid table name";
  return null;
}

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

const mcpServer = new Server(
  {
    name: "mysql-schema-inspector",
    version: "1.0.0",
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
  ],
}));

function quoteIdentifier(name: string): string {
  return name.split('.').map(p => `\`${p}\``).join('.');
}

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
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  console.error("MySQL Schema MCP Server running on stdio");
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
  shuttingDown = false;
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

if (process.env.NODE_ENV !== "test") {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
