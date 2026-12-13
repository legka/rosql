import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { loadProjectEnv } from "./env.js";
import { resolveConfigFile } from "./profile-file.js";
import { shutdown } from "./pool.js";
import { TOOL_DEFINITIONS, handleCallTool } from "./tools.js";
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
  }
);

mcpServer.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOL_DEFINITIONS,
}));

mcpServer.setRequestHandler(CallToolRequestSchema, handleCallTool);

function resolvedConfigFile(): string | undefined {
  try {
    return resolveConfigFile(process.env);
  } catch {
    return undefined;
  }
}

async function main() {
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
