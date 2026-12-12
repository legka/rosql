import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mysql from "mysql2/promise";
import pg from "pg";

const enabled = process.env.RUN_INTEGRATION === "1";
const root = path.resolve(import.meta.dirname);
const password = "mcp-pass";
const sql = "SELECT name FROM app.users WHERE id = 1";

let mysqlName = "";
let pgName = "";
let handleCallTool: (typeof import("./src/tools.js"))["handleCallTool"];

function docker(args: string[], allowFailure = false): string {
  try {
    return execFileSync("docker", args, { encoding: "utf8" }).trim();
  } catch (error) {
    if (allowFailure) return "";
    throw error;
  }
}

function hostPort(name: string, containerPort: string): number {
  const raw = docker(["port", name, containerPort]);
  const match = raw.match(/:(\d+)\s*$/);
  if (!match) throw new Error(`no host port for ${name} ${containerPort}: ${raw}`);
  return Number(match[1]);
}

async function waitFor(label: string, probe: () => Promise<void>) {
  const deadline = Date.now() + 90_000;
  let last = "";
  while (Date.now() < deadline) {
    try {
      await probe();
      return;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error(`${label} did not become ready: ${last}`);
}

function removeContainers() {
  if (mysqlName) docker(["rm", "-f", mysqlName], true);
  if (pgName) docker(["rm", "-f", pgName], true);
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const result = await handleCallTool({
    method: "tools/call",
    params: { name, arguments: args },
  } as any);
  return result.content[0]?.text ?? "";
}

describe.skipIf(!enabled)("live MySQL and Postgres", () => {
  beforeAll(async () => {
    const suffix = `${process.pid}-${Date.now()}`;
    mysqlName = `mysql-mcp-it-${suffix}-mysql`;
    pgName = `mysql-mcp-it-${suffix}-pg`;
    docker([
      "run", "-d", "--rm", "--name", mysqlName,
      "-p", "127.0.0.1::3306",
      "-e", "MYSQL_ROOT_PASSWORD=rootpass",
      "-e", "MYSQL_DATABASE=app",
      "mysql:8.4",
      "--mysql-native-password=ON",
    ]);
    docker([
      "run", "-d", "--rm", "--name", pgName,
      "-p", "127.0.0.1::5432",
      "-e", "POSTGRES_PASSWORD=rootpass",
      "-e", "POSTGRES_DB=app",
      "postgres:16",
    ]);
    const mysqlPort = hostPort(mysqlName, "3306");
    const pgPort = hostPort(pgName, "5432");

    await waitFor("mysql", async () => {
      const conn = await mysql.createConnection({
        host: "127.0.0.1", port: mysqlPort, user: "root", password: "rootpass", database: "app",
        // Root uses caching_sha2. The fixture user below uses the native plugin so the
        // product pool can connect without fetching the server RSA key.
        allowPublicKeyRetrieval: true,
      });
      try {
        await conn.query("CREATE TABLE IF NOT EXISTS users (id INT NOT NULL PRIMARY KEY, name VARCHAR(64) NOT NULL)");
        await conn.query("INSERT INTO users (id, name) VALUES (1, 'ada') ON DUPLICATE KEY UPDATE name = 'ada'");
        await conn.query("CREATE USER IF NOT EXISTS 'mcp'@'%' IDENTIFIED WITH mysql_native_password BY 'mcp-pass'");
        await conn.query("GRANT SELECT ON app.* TO 'mcp'@'%'");
        await conn.query("FLUSH PRIVILEGES");
      } finally {
        await conn.end();
      }
    });

    await waitFor("postgres", async () => {
      const client = new pg.Client({
        host: "127.0.0.1", port: pgPort, user: "postgres", password: "rootpass", database: "app",
      });
      await client.connect();
      try {
        await client.query("CREATE SCHEMA IF NOT EXISTS app");
        await client.query("CREATE TABLE IF NOT EXISTS app.users (id integer PRIMARY KEY, name text NOT NULL)");
        await client.query("INSERT INTO app.users (id, name) VALUES (1, 'ada') ON CONFLICT (id) DO UPDATE SET name = 'ada'");
        await client.query("DO $$ BEGIN CREATE USER mcp WITH PASSWORD 'mcp-pass'; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
        await client.query("GRANT USAGE ON SCHEMA app TO mcp");
        await client.query("GRANT SELECT ON ALL TABLES IN SCHEMA app TO mcp");
      } finally {
        await client.end();
      }
    });

    process.env.NODE_ENV = "test";
    process.env.MYSQL_ENV = path.join(os.tmpdir(), "mysql-mcp-integration-missing.env");
    delete process.env.MYSQL_CONFIG;
    process.env.MYSQL_HOST = "127.0.0.1";
    process.env.MYSQL_PORT = String(mysqlPort);
    process.env.MYSQL_USER = "mcp";
    process.env.MYSQL_PASSWORD = password;
    process.env.MYSQL_DIALECT = "mysql";
    process.env.MYSQL_CONNECTIONS = "pg";
    process.env.MYSQL_PG_DIALECT = "postgres";
    process.env.MYSQL_PG_HOST = "127.0.0.1";
    process.env.MYSQL_PG_PORT = String(pgPort);
    process.env.MYSQL_PG_USER = "mcp";
    process.env.MYSQL_PG_PASSWORD = password;
    process.env.MYSQL_PG_DATABASE = "app";
    ({ handleCallTool } = await import("./src/tools.js"));
  }, 180_000);

  afterAll(async () => {
    try {
      const { shutdown } = await import("./src/pool.js");
      await shutdown();
    } catch {
      // The pools may never have opened.
    }
    removeContainers();
  });

  it("reads the MySQL fixture through the tools", async () => {
    expect(await callTool("show_databases")).toContain("app");
    expect(await callTool("show_tables", { database: "app" })).toContain("users");
    expect(await callTool("show_create_table", { table: "app.users" })).toContain("CREATE TABLE");
    expect(await callTool("run_select_query", { sql })).toContain("ada");
  });

  it("reads the Postgres fixture through the tools", async () => {
    const connection = "pg";
    expect(await callTool("show_databases", { connection })).toContain("app");
    expect(await callTool("show_tables", { connection, database: "app" })).toContain("users");
    expect(await callTool("show_create_table", { connection, table: "app.users" })).toContain("CREATE TABLE");
    expect(await callTool("run_select_query", { connection, sql })).toContain("ada");
  });

  it("returns the fixture row from the CLI process", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "mysql-mcp-cli-home-"));
    const result = spawnSync(
      path.join(root, "node_modules", ".bin", "tsx"),
      ["src/cli.ts", "query", "--connection", "pg", sql],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          HOME: home,
          MYSQL_ENV: path.join(home, "missing.env"),
          MYSQL_HOST: process.env.MYSQL_HOST,
          MYSQL_PORT: process.env.MYSQL_PORT,
          MYSQL_USER: process.env.MYSQL_USER,
          MYSQL_PASSWORD: process.env.MYSQL_PASSWORD,
          MYSQL_DIALECT: "mysql",
          MYSQL_CONNECTIONS: "pg",
          MYSQL_PG_DIALECT: "postgres",
          MYSQL_PG_HOST: process.env.MYSQL_PG_HOST,
          MYSQL_PG_PORT: process.env.MYSQL_PG_PORT,
          MYSQL_PG_USER: process.env.MYSQL_PG_USER,
          MYSQL_PG_PASSWORD: process.env.MYSQL_PG_PASSWORD,
          MYSQL_PG_DATABASE: "app",
        },
      }
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("ada");
  });
});
