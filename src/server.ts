import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { loadProjectEnv } from "./env.js";
import { resolveConfigFile } from "./profile-file.js";
import { shutdown } from "./pool.js";
import { SERVER_INSTRUCTIONS, TOOL_DEFINITIONS, handleCallTool } from "./tools.js";
import { VERSION } from "./version.js";

export { handleCallTool };

const mcpServer = new Server(
  {
    name: "rosql-mcp",
    version: VERSION,
  },
  {
    capabilities: {
      tools: {},
    },
    instructions: SERVER_INSTRUCTIONS,
  }
);

mcpServer.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOL_DEFINITIONS,
}));

mcpServer.setRequestHandler(CallToolRequestSchema, handleCallTool);

export const SERVER_HELP = `rosql-mcp ${VERSION}: the rosql MCP server for MySQL and Postgres.

An MCP client starts this command and talks to it over stdio. It takes no arguments.
Register it in your MCP client as a local (stdio) server whose command is rosql-mcp.

  rosql help          the rosql commands, which call the same tools from a terminal
  rosql help config   the config file, which rosql-mcp and rosql both read

--help, -h      Print this text.
--version, -V   Print the rosql-mcp version.
`;

/** Handles the only arguments rosql-mcp accepts. Returns undefined when it should serve MCP. */
export function serverArgs(argv: string[]): { code: number; stdout: string; stderr: string } | undefined {
  if (argv.length === 0) return undefined;
  const [flag] = argv;
  if (argv.length === 1 && (flag === "--help" || flag === "-h")) return { code: 0, stdout: SERVER_HELP, stderr: "" };
  if (argv.length === 1 && (flag === "--version" || flag === "-V")) {
    return { code: 0, stdout: `rosql-mcp ${VERSION}\n`, stderr: "" };
  }
  return { code: 2, stdout: "", stderr: `Unknown argument: ${argv.join(" ")}\n\n${SERVER_HELP}` };
}

function resolvedConfigFile(): string | undefined {
  try {
    return resolveConfigFile(process.env);
  } catch {
    return undefined;
  }
}

async function main() {
  // Before the config is read: help and version must work without one.
  const early = serverArgs(process.argv.slice(2));
  if (early) {
    if (early.stdout) process.stdout.write(early.stdout);
    if (early.stderr) process.stderr.write(early.stderr);
    process.exitCode = early.code;
    return;
  }
  loadProjectEnv(resolvedConfigFile());

  // Registered here rather than at module load so that importing this module
  // (as the tests do) does not install global signal handlers. The binary
  // always runs main(), so it still gets both handlers.
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  console.error("rosql-mcp running on stdio");
}

if (process.env.NODE_ENV !== "test") {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
