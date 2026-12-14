import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { CLI_USAGE, COMMANDS, executeCli } from "./src/cli.js";
import { SERVER_HELP } from "./src/server.js";
import { SERVER_INSTRUCTIONS, TOOLS } from "./src/tools.js";

// The rules in openspec/specs/interface-conventions and openspec/specs/agent-skill.

/** Words and names that belong to the 3.0 surface. None may appear in agent- or user-facing text. */
const RETIRED = [/\bconnection\b/i, /--connection/, /\b-c\b/, /database\.table/, /run_select_query/, /\bshow_/, /\bshow-/];

function expectVocabulary(label: string, text: string) {
  for (const pattern of RETIRED) {
    expect(text, `${label} matches ${pattern}`).not.toMatch(pattern);
  }
}

describe("interface conventions", () => {
  it("tool names are exactly the five verb_noun names", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(["list_profiles", "list_schemas", "list_tables", "describe_table", "run_query"]);
    for (const tool of TOOLS) expect(tool.name).toMatch(/^(list|describe|run)_[a-z]+$/);
  });

  it("tool descriptions and server instructions use the vocabulary", () => {
    for (const tool of TOOLS) {
      expectVocabulary(tool.name, `${tool.summary}\n${tool.description}\n${JSON.stringify(tool.inputSchema)}`);
    }
    expectVocabulary("instructions", SERVER_INSTRUCTIONS);
  });

  it("server instructions name every tool and schema.table", () => {
    for (const tool of TOOLS) expect(SERVER_INSTRUCTIONS).toContain(tool.name);
    expect(SERVER_INSTRUCTIONS).toContain("schema.table");
  });

  it("run_query states the scan policy and points to describe_table", () => {
    const runQuery = TOOLS.find((tool) => tool.name === "run_query")!;
    expect(runQuery.description).toMatch(/full table scan/);
    expect(runQuery.description).toContain("describe_table");
  });

  it("every tool has a CLI command with the dashed name", () => {
    for (const tool of TOOLS) {
      const command = COMMANDS.find((item) => item.name === tool.name.replace(/_/g, "-"));
      expect(command?.tool, tool.name).toBe(tool);
    }
  });

  it("CLI-only commands are verb-noun, except help and version", () => {
    for (const command of COMMANDS.filter((item) => !item.tool)) {
      if (command.name === "help" || command.name === "version") continue;
      expect(command.name).toMatch(/^[a-z]+-[a-z]+$/);
    }
  });

  it("CLI help uses the vocabulary", async () => {
    expectVocabulary("rosql help", CLI_USAGE);
    expectVocabulary("rosql-mcp --help", SERVER_HELP);
    expect(CLI_USAGE).toContain("--profile");
    expect(CLI_USAGE).toContain("schema.table");
    for (const topic of [...COMMANDS.map((command) => command.name), "config"]) {
      const result = await executeCli(["help", topic]);
      expect(result.code, topic).toBe(0);
      expectVocabulary(`rosql help ${topic}`, result.stdout);
    }
  });
  it("the skill names every tool and command and uses the vocabulary", () => {
    const skill = fs.readFileSync(new URL("./skills/rosql/SKILL.md", import.meta.url), "utf8");
    expect(skill).toMatch(/^---\nname: rosql\ndescription: /);
    for (const tool of TOOLS) {
      expect(skill).toContain(`\`${tool.name}\``);
      expect(skill).toContain(`rosql ${tool.name.replace(/_/g, "-")}`);
    }
    expectVocabulary("skill", skill);
    expect(skill).toContain("rosql help config");
    for (const key of ["max_explain_rows", "ssl_reject_unauthorized", "idle_timeout_ms"]) expect(skill).not.toContain(key);
  });
});
