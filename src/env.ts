import os from "os";
import path from "path";
import dotenv from "dotenv";

export const CONFIG_DIR = ".rosql";

export function configHome(home = os.homedir()): string {
  return path.join(home, CONFIG_DIR);
}

/** Picks the current config path, or a deprecated one when only that exists. */
export function chooseConfigFile(
  primary: string,
  deprecated: string[],
  exists: (file: string) => boolean
): { file: string; warning?: string } | undefined {
  if (exists(primary)) return { file: primary };
  for (const candidate of deprecated) {
    if (!exists(candidate)) continue;
    return {
      file: candidate,
      warning:
        `WARNING: Using deprecated config path ${candidate}.\n` +
        `Please move your configuration to ${primary}.`,
    };
  }
  return undefined;
}

let warned = false;

function warnOnce(message: string) {
  if (warned) return;
  warned = true;
  console.error(message);
}

/** MYSQL_CONFIG and MYSQL_ENV are retired names. They are not read. */
export function noteRetiredOverrides(env: Record<string, string | undefined>) {
  const lines: string[] = [];
  if (env.MYSQL_CONFIG) lines.push("WARNING: MYSQL_CONFIG is retired. Set ROSQL_CONFIG to the config file.");
  if (env.MYSQL_ENV) lines.push("WARNING: MYSQL_ENV is retired. Set ROSQL_ENV to the dotenv file.");
  if (lines.length === 0) return;
  warnOnce(lines.join("\n"));
}

/**
 * Loads secrets for `password_env`. `ROSQL_ENV` selects the file.
 * Otherwise the file is `.env` beside the resolved config file.
 * Quiet so a status line never lands on stdout.
 */
export function verboseEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ROSQL_VERBOSE === "1" || env.ROSQL_VERBOSE === "true";
}

/** Operational detail on stderr. Off unless ROSQL_VERBOSE is 1 or true. */
export function logVerbose(message: string): void {
  if (verboseEnabled()) console.error(`rosql: ${message}`);
}

export function loadProjectEnv(configFile?: string): void {
  noteRetiredOverrides(process.env);
  const envFile = process.env.ROSQL_ENV || (configFile ? path.join(path.dirname(configFile), ".env") : undefined);
  if (!envFile) return;
  dotenv.config({ path: envFile, quiet: true });
}
