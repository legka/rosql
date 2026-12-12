import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { loadProjectEnv } from "./env.js";
import { encryptPassword, keyFromEnv, PASSWORD_KEY_ENV, PasswordCryptoError } from "./password-crypto.js";
import { formatConfigHelp } from "./profile-file.js";
import { shutdown } from "./pool.js";
import { handleCallTool } from "./tools.js";

export const CLI_USAGE = `Usage: rosql <command> [arguments] [--connection <name>]

Commands:
  show-databases
  show-tables <database>
  show-create-table <table>
  query <sql>
  encrypt-password   Read a password from stdin and print a password_encrypted value
  help

--connection, -c   Profile name. Omit it to use the default profile.
--key-env <name>   For encrypt-password, environment variable holding the key. Default: ROSQL_KEY.

${formatConfigHelp()}
`;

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
}

function fail(message: string): CliResult {
  return { code: 2, stdout: "", stderr: `${message}\n${CLI_USAGE}` };
}

export function parseCliArgs(argv: string[]): { ok: true; invocation: Invocation } | { ok: false; result: CliResult } {
  const positionals: string[] = [];
  let connection: string | undefined;
  let keyEnv: string | undefined;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      help = true;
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
    return { ok: true, invocation: { help: true, command: "help", positionals: [], connection, keyEnv } };
  }
  return { ok: true, invocation: { help: false, command, positionals: positionals.slice(1), connection, keyEnv } };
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

function toolRequest(name: string, args: Record<string, unknown>) {
  return { method: "tools/call" as const, params: { name, arguments: args } };
}

export async function executeCli(argv: string[], options?: { stdin?: string }): Promise<CliResult> {
  const parsed = parseCliArgs(argv);
  if (parsed.ok === false) return parsed.result;
  const { invocation } = parsed;
  if (invocation.help) return { code: 0, stdout: CLI_USAGE, stderr: "" };
  if (invocation.keyEnv && invocation.command !== "encrypt-password") {
    return fail("--key-env is only valid with encrypt-password");
  }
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

async function main() {
  loadProjectEnv();
  const argv = process.argv.slice(2);
  const stdin = argv[0] === "encrypt-password" ? await readStdin() : undefined;
  const result = await executeCli(argv, { stdin });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.code);
}

if (process.env.NODE_ENV !== "test") {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
