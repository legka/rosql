import os from "os";
import path from "path";
import dotenv from "dotenv";

export const CONFIG_DIR = ".rosql";

export function configHome(home = os.homedir()): string {
  return path.join(home, CONFIG_DIR);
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
  const envFile = process.env.ROSQL_ENV || (configFile ? path.join(path.dirname(configFile), ".env") : undefined);
  if (!envFile) return;
  dotenv.config({ path: envFile, quiet: true });
}
