import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";

export const CONFIG_DIR = ".rosql";
const DEPRECATED_CONFIG_DIRS = [".mysql-mcp-server", ".mysql-schema-mcp-server"];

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

function configCandidates(home: string, filename: string): { primary: string; deprecated: string[] } {
  return {
    primary: path.join(home, CONFIG_DIR, filename),
    deprecated: DEPRECATED_CONFIG_DIRS.map((dir) => path.join(home, dir, filename)),
  };
}

let warned = false;

function warnOnce(message: string) {
  if (warned) return;
  warned = true;
  console.error(message);
}

/** Loads the project env file. Quiet so a status line never lands on stdout. */
export function loadProjectEnv(): void {
  let envFile = process.env.MYSQL_ENV;
  if (!envFile) {
    const { primary, deprecated } = configCandidates(os.homedir(), ".env");
    const chosen = chooseConfigFile(primary, deprecated, (file) => fs.existsSync(file));
    if (chosen?.warning) warnOnce(chosen.warning);
    envFile = chosen?.file ?? primary;
  }
  dotenv.config({ path: envFile, quiet: true });
}
