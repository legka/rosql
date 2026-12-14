import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { loadProjectEnv } from "./env.js";
import { encryptPassword, keyFromEnv, PASSWORD_KEY_ENV, PasswordCryptoError } from "./password-crypto.js";
import { formatConfigHelp, loadRuntimeConfig, resolveConfigFile, summarizeProfiles, type RuntimeConfig } from "./profile-file.js";
import { shutdown } from "./pool.js";
import { handleCallTool } from "./tools.js";
import { VERSION } from "./version.js";

const CONNECTION_FLAG = "--connection, -c   Profile name. Omit it to use the default profile.";

export const CLI_USAGE = `Usage: rosql <command> [arguments] [--connection <name>]

Commands:
  show-databases
  show-tables <database>
  show-create-table <table>
  query <sql>
  encrypt-password   Read a password from stdin and print a password_encrypted value
  profiles           List profiles. Does not print passwords
  version            Print the rosql version
  help [command]     This page, or help for one command

--connection, -c   Profile name. Omit it to use the default profile.
--key-env <name>   For encrypt-password, environment variable holding the key. Default: ROSQL_KEY.
--help, -h         Help for one command: rosql <command> --help
--version, -V      Print the rosql version
--verbose, -v      Log the config file, profile, and pool open or close on stderr

${formatConfigHelp()}
`;

const COMMAND_HELP: Record<string, string> = {
  "show-databases": `Usage: rosql show-databases [--connection <name>]

List databases on a MySQL connection, or schemas on a Postgres connection.

${CONNECTION_FLAG}
`,
  "show-tables": `Usage: rosql show-tables <database> [--connection <name>]

List tables in a MySQL database, or in a Postgres schema.

${CONNECTION_FLAG}
`,
  "show-create-table": `Usage: rosql show-create-table <table> [--connection <name>]

Show the CREATE TABLE statement for one table.
MySQL accepts table or database.table. Postgres requires schema.table.

${CONNECTION_FLAG}
`,
  query: `Usage: rosql query <sql> [--connection <name>]

Run one read-only SELECT. Remaining words are joined into the SQL string.
MySQL tables must be database.table. Postgres tables must be schema.table.

${CONNECTION_FLAG}
`,
  version: `Usage: rosql version

Print the rosql version.
`,
  profiles: `Usage: rosql profiles

List each profile's name, title, dialect, and host.
The default profile is marked. Passwords are not printed.
`,
  "encrypt-password": `Usage: rosql encrypt-password [--key-env <name>]

Read a password from stdin and print a password_encrypted value.
Create a 32-byte key with: openssl rand -base64 32
This command does not create a key.
Use printf so the password has no trailing newline:

  export ROSQL_KEY="$(openssl rand -base64 32)"
  printf '%s' 'strong_password' | rosql encrypt-password

Put the printed v1: token on the profile as password_encrypted and remove any other password source.
Keep the key permanently. The token cannot be decrypted without that same key, and the password cannot be recovered from the token.
Store ROSQL_KEY where it is present whenever rosql or rosql-mcp starts:
  - the process environment, such as the MCP client configuration
  - .env in the same directory as the config file
  - the file named by ROSQL_ENV
Do not put the key in config.ini. A key already set in the process is kept; the .env file does not replace it.
--key-env names another variable; set password_key_env to that name on the profile and store that variable in one of the same places.

--key-env <name>   Environment variable holding the key. Default: ROSQL_KEY.
`,
};

/** True when encrypt-password must read stdin. Help does not. */
export function cliReadsStdin(argv: string[]): boolean {
  const parsed = parseCliArgs(argv);
  return parsed.ok && !parsed.invocation.help && parsed.invocation.command === "encrypt-password";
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
  connection?: string;
  keyEnv?: string;
  verbose: boolean;
}

function fail(message: string): CliResult {
  return { code: 2, stdout: "", stderr: `${message}\n${CLI_USAGE}` };
}

export function parseCliArgs(argv: string[]): { ok: true; invocation: Invocation } | { ok: false; result: CliResult } {
  const positionals: string[] = [];
  let connection: string | undefined;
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
    if (token === "--connection" || token === "-c") {
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) return { ok: false, result: fail("Missing value for --connection") };
      connection = value;
      i++;
      continue;
    }
    if (token === "--key-env") {
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) return { ok: false, result: fail("Missing value for --key-env") };
      keyEnv = value;
      i++;
      continue;
    }
    if (token.startsWith("--key-env=")) {
      const value = token.slice("--key-env=".length);
      if (!value) return { ok: false, result: fail("Missing value for --key-env") };
      keyEnv = value;
      continue;
    }
    if (token.startsWith("--connection=")) {
      const value = token.slice("--connection=".length);
      if (!value) return { ok: false, result: fail("Missing value for --connection") };
      connection = value;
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
      invocation: { help: true, command: topic && topic !== "help" ? topic : "help", positionals: [], connection, keyEnv, verbose },
    };
  }
  if (command === "profiles") {
    if (positionals.length > 1) return { ok: false, result: fail("profiles takes no arguments") };
    return { ok: true, invocation: { help: false, command: "profiles", positionals: [], connection, keyEnv, verbose } };
  }
  if (version || command === "version") {
    const extra = positionals.filter((word) => word !== "version");
    if (extra.length > 0) return { ok: false, result: fail("version takes no arguments") };
    return { ok: true, invocation: { help: false, command: "version", positionals: [], connection, keyEnv, verbose } };
  }
  return { ok: true, invocation: { help: false, command, positionals: positionals.slice(1), connection, keyEnv, verbose } };
}

function helpResult(command: string): CliResult {
  if (command === "help") return { code: 0, stdout: CLI_USAGE, stderr: "" };
  const text = COMMAND_HELP[command];
  if (!text) return fail(`Unknown command ${command}`);
  return { code: 0, stdout: text, stderr: "" };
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

function formatProfiles(runtime: RuntimeConfig): string {
  const rows = [
    ["name", "title", "dialect", "host", "default"],
    ...summarizeProfiles(runtime).map((profile) => [
      profile.name,
      profile.title ?? "",
      profile.dialect,
      profile.host,
      profile.default ? "yes" : "",
    ]),
  ];
  const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => row[index].length)));
  return rows.map((row) => row.map((cell, index) => cell.padEnd(widths[index])).join("  ").trimEnd()).join("\n") + "\n";
}

function profilesCommand(): CliResult {
  try {
    return { code: 0, stdout: formatProfiles(loadRuntimeConfig()), stderr: "" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: 1, stdout: "", stderr: `${message}\n` };
  }
}

function toolRequest(name: string, args: Record<string, unknown>) {
  return { method: "tools/call" as const, params: { name, arguments: args } };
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
  if (invocation.command === "version") {
    return { code: 0, stdout: `rosql ${VERSION}\n`, stderr: "" };
  }
  if (invocation.command === "profiles") return profilesCommand();
  if (invocation.command === "encrypt-password") {
    return encryptPasswordCommand(invocation, options?.stdin ?? "");
  }

  const connection = invocation.connection === undefined ? {} : { connection: invocation.connection };
  let request: ReturnType<typeof toolRequest>;
  switch (invocation.command) {
    case "show-databases":
      if (invocation.positionals.length !== 0) return fail("show-databases takes no arguments");
      request = toolRequest("show_databases", connection);
      break;
    case "show-tables":
      if (invocation.positionals.length !== 1) return fail("show-tables requires <database>");
      request = toolRequest("show_tables", { ...connection, database: invocation.positionals[0] });
      break;
    case "show-create-table":
      if (invocation.positionals.length !== 1) return fail("show-create-table requires <table>");
      request = toolRequest("show_create_table", { ...connection, table: invocation.positionals[0] });
      break;
    case "query":
      if (invocation.positionals.length === 0) return fail("query requires <sql>");
      request = toolRequest("run_select_query", { ...connection, sql: invocation.positionals.join(" ") });
      break;
    default:
      return fail(invocation.command ? `Unknown command ${invocation.command}` : "Missing command");
  }

  try {
    const result = await handleCallTool(request);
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

function readStdin(): Promise<string> {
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
