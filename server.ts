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
import { getPool, shutdown } from "./pool.js";
import { validateDatabaseName, validateTableName, quoteIdentifier } from "./validation.js";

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
