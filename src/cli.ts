import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { loadProjectEnv } from "./env.js";
import { encryptPassword, keyFromEnv, PASSWORD_KEY_ENV, PasswordCryptoError } from "./password-crypto.js";
import { formatConfigHelp, resolveConfigFile } from "./profile-file.js";
import { shutdown } from "./pool.js";
import { SKILL_TEXT } from "./skill-text.js";
import { handleCallTool, TOOLS, type RosqlTool } from "./tools.js";
import { VERSION } from "./version.js";

type Group = "Explore and query" | "Setup" | "Other";

/** One `rosql` command. Tool commands are built from the tool list; the rest are listed below it. */
interface CliCommand {
  name: string;
  group: Group;
  summary: string;
  /** What follows the command name in the usage line, such as `<schema>`. */
  args: string;
  /** Help text after the usage line. */
  details: string;
  /** Flag lines shown in this command's help. */
  flags: string[];
  tool?: RosqlTool;
}

const PROFILE_FLAG = "--profile, -p <name>   Profile to use. Omit it to use the default profile.";
const KEY_ENV_FLAG = "--key-env <name>       Environment variable holding the key. Default: ROSQL_KEY.";

/** How a tool argument is written on the command line, when that differs from its name. */
const PLACEHOLDERS: Record<string, string> = { table: "schema.table" };
/** The tool argument a command may read from stdin instead of the command line. */
const STDIN_ARGUMENTS: Record<string, string> = { run_query: "sql" };

/** The CLI command for a tool: the tool name with `-` for `_`. */
export function commandName(toolName: string): string {
  return toolName.replace(/_/g, "-");
}

function wrap(text: string, width = 80): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

function toolCommand(tool: RosqlTool): CliCommand {
  const stdinArgument = STDIN_ARGUMENTS[tool.name];
  const args = (tool.inputSchema.required ?? [])
    .map((arg) => {
      const label = PLACEHOLDERS[arg] ?? arg;
      return arg === stdinArgument ? `[${label}]` : `<${label}>`;
    })
    .join(" ");
  const details = [wrap(tool.description)];
  if (stdinArgument) {
    details.push(wrap(
      `With no ${stdinArgument} argument, or with -, the ${stdinArgument} is read from stdin, which avoids shell quoting. ` +
      `Otherwise the remaining words are joined into one string.`,
    ));
    details.push(`  rosql run-query <<'SQL'\n  SELECT id FROM app.users WHERE id = 1\n  SQL`);
  }
  details.push(`MCP tool: ${tool.name}`);
  return {
    name: commandName(tool.name),
    group: "Explore and query",
    summary: tool.summary,
    args,
    details: details.join("\n\n"),
    flags: "profile" in tool.inputSchema.properties ? [PROFILE_FLAG] : [],
    tool,
  };
}

const ENCRYPT_PASSWORD_DETAILS = `Read a password from stdin and print a password_encrypted value.
Create a 32-byte key with: openssl rand -base64 32
This command does not create a key.
Use printf so the password has no trailing newline:

  export ROSQL_KEY="$(openssl rand -base64 32)"
  printf '%s' 'strong_password' | rosql encrypt-password

Put the printed v1: token on the profile as password_encrypted and remove any other password source.
Keep the key permanently. The token cannot be decrypted without that same key, and the password cannot be recovered from the token.
Store ROSQL_KEY where it is present whenever rosql or rosql-mcp starts:
  - the process environment, such as the MCP client's server settings
  - .env in the same directory as the config file
  - the file named by ROSQL_ENV
Do not put the key in config.ini. A key already set in the process is kept; the .env file does not replace it.
--key-env names another variable; set password_key_env to that name on the profile and store that variable in one of the same places.`;

export const COMMANDS: CliCommand[] = [
  ...TOOLS.map(toolCommand),
  {
    name: "encrypt-password",
    group: "Setup",
    summary: "Encrypt a password from stdin for password_encrypted",
    args: "",
    details: ENCRYPT_PASSWORD_DETAILS,
    flags: [KEY_ENV_FLAG],
  },
  {
    name: "print-skill",
    group: "Setup",
    summary: "Print the rosql skill for AI agents",
    args: "",
    details: `Print the rosql skill (SKILL.md) on stdout. It teaches an AI agent to use these commands and the MCP tools.
Save it where your agent loads skills, for example:

  mkdir -p <skills-dir>/rosql
  rosql print-skill > <skills-dir>/rosql/SKILL.md

Run it again after upgrading rosql, so the skill matches the installed version.`,
    flags: [],
  },
  {
    name: "help",
    group: "Other",
    summary: "This page, help for one command, or the config file reference",
    args: "[command|config]",
    details: "Print this page, the help for one command, or, with config, the config file reference.",
    flags: [],
  },
  {
    name: "version",
    group: "Other",
    summary: "Print the rosql version",
    args: "",
    details: "Print the rosql version.",
    flags: [],
  },
];

function signature(command: CliCommand): string {
  return command.args ? `${command.name} ${command.args}` : command.name;
}

function formatUsage(): string {
  const width = Math.max(...COMMANDS.map((command) => signature(command).length)) + 3;
  const groups: Group[] = ["Explore and query", "Setup", "Other"];
  const sections = groups.map((group) => [
    `${group}:`,
    ...COMMANDS.filter((command) => command.group === group)
      .map((command) => `  ${signature(command).padEnd(width)}${command.summary}`),
  ].join("\n"));
  return `Usage: rosql <command> [arguments] [--profile <name>]

${sections.join("\n\n")}

Flags:
  ${PROFILE_FLAG}
  --key-env <name>       For encrypt-password: environment variable holding the key. Default: ROSQL_KEY.
  --verbose, -v          Log the config file, profile, and pool open or close on stderr.
  --help, -h             Help for one command: rosql <command> --help
  --version, -V          Print the rosql version.

Explore and query commands print the tool's JSON result on stdout.
Config file: ROSQL_CONFIG, otherwise ./.rosql/config.ini, otherwise ~/.rosql/config.ini.
rosql help config describes the file and every parameter.
`;
}

export const CLI_USAGE = formatUsage();

function commandHelp(command: CliCommand): string {
  const usesProfile = command.flags.includes(PROFILE_FLAG);
  const usage = `Usage: rosql ${signature(command)}${usesProfile ? " [--profile <name>]" : ""}`;
  const flags = command.flags.length > 0 ? `\n\n${command.flags.join("\n")}` : "";
  return `${usage}\n\n${command.details}${flags}\n`;
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface Invocation {
  help: boolean;
  command: string;
  positionals: string[];
  profile?: string;
  keyEnv?: string;
  verbose: boolean;
}

function fail(message: string): CliResult {
  return { code: 2, stdout: "", stderr: `${message}\n${CLI_USAGE}` };
}

/** Reads `--name value` or `--name=value`. */
function flagValue(argv: string[], i: number, long: string, short?: string): { value?: string; skip: number } | undefined {
  const token = argv[i];
  if (token === long || (short && token === short)) {
    const value = argv[i + 1];
    return { value: value && !value.startsWith("-") ? value : undefined, skip: 1 };
  }
  if (token.startsWith(`${long}=`)) {
    const value = token.slice(long.length + 1);
    return { value: value || undefined, skip: 0 };
  }
  return undefined;
}

export function parseCliArgs(argv: string[]): { ok: true; invocation: Invocation } | { ok: false; result: CliResult } {
  const positionals: string[] = [];
  let profile: string | undefined;
  let keyEnv: string | undefined;
  let help = false;
  let version = false;
  let verbose = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      help = true;
      continue;
    }
    if (token === "--version" || token === "-V") {
      version = true;
      continue;
    }
    if (token === "--verbose" || token === "-v") {
      verbose = true;
      continue;
    }
    if (token === "-") {
      positionals.push(token);
      continue;
    }
    if (flagValue(argv, i, "--connection", "-c")) {
      return { ok: false, result: fail("--connection was renamed to --profile") };
    }
    const profileFlag = flagValue(argv, i, "--profile", "-p");
    if (profileFlag) {
      if (!profileFlag.value) return { ok: false, result: fail("Missing value for --profile") };
      profile = profileFlag.value;
      i += profileFlag.skip;
      continue;
    }
    const keyEnvFlag = flagValue(argv, i, "--key-env");
    if (keyEnvFlag) {
      if (!keyEnvFlag.value) return { ok: false, result: fail("Missing value for --key-env") };
      keyEnv = keyEnvFlag.value;
      i += keyEnvFlag.skip;
      continue;
    }
    if (token.startsWith("-")) return { ok: false, result: fail(`Unknown flag ${token}`) };
    positionals.push(token);
  }

  const command = positionals[0] ?? "";
  if (help || command === "help") {
    const topic = command === "help" || command === "" ? positionals[1] : command;
    return {
      ok: true,
      invocation: { help: true, command: topic && topic !== "help" ? topic : "help", positionals: [], profile, keyEnv, verbose },
    };
  }
  if (version || command === "version") {
    const extra = positionals.filter((word) => word !== "version");
    if (extra.length > 0) return { ok: false, result: fail("version takes no arguments") };
    return { ok: true, invocation: { help: false, command: "version", positionals: [], profile, keyEnv, verbose } };
  }
  return { ok: true, invocation: { help: false, command, positionals: positionals.slice(1), profile, keyEnv, verbose } };
}

function findCommand(name: string): CliCommand | undefined {
  return COMMANDS.find((command) => command.name === name);
}

/** True when the command takes its input from stdin. Help never does. */
function readsStdin(invocation: Invocation): boolean {
  if (invocation.help) return false;
  if (invocation.command === "encrypt-password") return true;
  const tool = findCommand(invocation.command)?.tool;
  if (!tool || !STDIN_ARGUMENTS[tool.name]) return false;
  const { positionals } = invocation;
  return positionals.length === 0 || (positionals.length === 1 && positionals[0] === "-");
}

/** True when main() must read stdin before running the command. */
export function cliReadsStdin(argv: string[]): boolean {
  const parsed = parseCliArgs(argv);
  return parsed.ok && readsStdin(parsed.invocation);
}

function helpResult(topic: string): CliResult {
  if (topic === "help") return { code: 0, stdout: CLI_USAGE, stderr: "" };
  if (topic === "config") return { code: 0, stdout: `${formatConfigHelp()}\n`, stderr: "" };
  const command = findCommand(topic);
  if (!command) return fail(`Unknown command or help topic ${topic}`);
  return { code: 0, stdout: commandHelp(command), stderr: "" };
}

function encryptPasswordCommand(invocation: Invocation, stdin: string): CliResult {
  if (invocation.positionals.length !== 0) return fail("encrypt-password reads the password from stdin");
  const password = stdin.replace(/\r?\n$/, "");
  if (!password) return { code: 1, stdout: "", stderr: "encrypt-password requires a password on stdin\n" };
  const envName = invocation.keyEnv || PASSWORD_KEY_ENV;
  try {
    const token = encryptPassword(password, keyFromEnv(process.env, envName));
    return { code: 0, stdout: `${token}\n`, stderr: "" };
  } catch (error) {
    const message = error instanceof PasswordCryptoError ? error.message : "encrypt-password failed";
    return { code: 1, stdout: "", stderr: `${message}\n` };
  }
}

/** Maps the command line onto the tool's arguments, or returns the usage error. */
function toolArguments(command: CliCommand, invocation: Invocation, stdin: string | undefined): Record<string, unknown> | CliResult {
  const tool = command.tool!;
  const required = tool.inputSchema.required ?? [];
  const stdinArgument = STDIN_ARGUMENTS[tool.name];
  const args: Record<string, unknown> = {};
  if (invocation.profile !== undefined) {
    if (!("profile" in tool.inputSchema.properties)) return fail(`${command.name} does not take --profile`);
    args.profile = invocation.profile;
  }
  if (stdinArgument) {
    const value = readsStdin(invocation) ? (stdin ?? "").trim() : invocation.positionals.join(" ");
    if (!value) return fail(`${command.name} requires ${stdinArgument} as an argument or on stdin`);
    args[stdinArgument] = value;
    return args;
  }
  if (invocation.positionals.length !== required.length) {
    if (required.length === 0) return fail(`${command.name} takes no arguments`);
    return fail(`${command.name} requires ${command.args}`);
  }
  required.forEach((name, index) => {
    args[name] = invocation.positionals[index];
  });
  return args;
}

async function runTool(command: CliCommand, args: Record<string, unknown>): Promise<CliResult> {
  try {
    const result = await handleCallTool({ method: "tools/call", params: { name: command.tool!.name, arguments: args } });
    const text = result.content[0]?.text ?? "";
    if (result.isError) return { code: 1, stdout: "", stderr: `${text}\n` };
    return { code: 0, stdout: text.endsWith("\n") ? text : `${text}\n`, stderr: "" };
  } catch (error: unknown) {
    if (error instanceof McpError) return { code: 1, stdout: "", stderr: `${error.message}\n` };
    const message = error instanceof Error ? error.message : String(error);
    return { code: 1, stdout: "", stderr: `${message}\n` };
  } finally {
    await shutdown();
  }
}

export async function executeCli(argv: string[], options?: { stdin?: string }): Promise<CliResult> {
  const parsed = parseCliArgs(argv);
  if (parsed.ok === false) return parsed.result;
  const { invocation } = parsed;
  if (invocation.verbose) process.env.ROSQL_VERBOSE = "1";
  if (invocation.help) return helpResult(invocation.command);
  if (invocation.keyEnv && invocation.command !== "encrypt-password") {
    return fail("--key-env is only valid with encrypt-password");
  }
  if (invocation.command === "version") return { code: 0, stdout: `rosql ${VERSION}\n`, stderr: "" };
  if (invocation.command === "encrypt-password") return encryptPasswordCommand(invocation, options?.stdin ?? "");
  if (invocation.command === "print-skill") {
    if (invocation.positionals.length > 0 || invocation.profile !== undefined) return fail("print-skill takes no arguments");
    return { code: 0, stdout: SKILL_TEXT, stderr: "" };
  }

  const command = findCommand(invocation.command);
  if (!command?.tool) return fail(invocation.command ? `Unknown command ${invocation.command}` : "Missing command");
  const args = toolArguments(command, invocation, options?.stdin);
  if ("code" in args && "stderr" in args) return args as CliResult;
  return runTool(command, args);
}

function readStdin(): Promise<string> {
  // A terminal has no piped input: treat it as empty rather than wait for the user to type.
  if (process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

function resolvedConfigFile(): string | undefined {
  try {
    return resolveConfigFile(process.env);
  } catch {
    return undefined;
  }
}

async function main() {
  loadProjectEnv(resolvedConfigFile());
  const argv = process.argv.slice(2);
  const stdin = cliReadsStdin(argv) ? await readStdin() : undefined;
  const result = await executeCli(argv, { stdin });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  // No process.exit here: writes to a pipe are asynchronous, and exiting early truncates them.
  process.exitCode = result.code;
}

if (process.env.NODE_ENV !== "test") {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
