import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";

/** Loads the project env file. Quiet so a status line never lands on stdout. */
export function loadProjectEnv(): void {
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
  dotenv.config({ path: envFile, quiet: true });
}
