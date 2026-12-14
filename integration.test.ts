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
        await conn.query(
          "CREATE TABLE IF NOT EXISTS orders (id INT NOT NULL PRIMARY KEY, number VARCHAR(32) NOT NULL COMMENT 'order no', " +
          "user_id INT NOT NULL, UNIQUE KEY orders_number (number), CONSTRAINT orders_user FOREIGN KEY (user_id) REFERENCES users (id))",
        );
        await conn.query("CREATE OR REPLACE VIEW active_users AS SELECT id, name FROM users");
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
        await client.query(
          "CREATE TABLE IF NOT EXISTS app.orders (id integer PRIMARY KEY, number text NOT NULL, user_id integer NOT NULL, " +
          "CONSTRAINT orders_user FOREIGN KEY (user_id) REFERENCES app.users (id))",
        );
        await client.query("CREATE UNIQUE INDEX IF NOT EXISTS orders_number ON app.orders (number)");
        await client.query("COMMENT ON COLUMN app.orders.number IS 'order no'");
        await client.query("CREATE OR REPLACE VIEW app.active_users AS SELECT id, name FROM app.users");
        await client.query("DO $$ BEGIN CREATE USER mcp WITH PASSWORD 'mcp-pass'; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
        await client.query("GRANT USAGE ON SCHEMA app TO mcp");
        await client.query("GRANT SELECT ON ALL TABLES IN SCHEMA app TO mcp");
      } finally {
        await client.end();
      }
    });

    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-integration-"));
    const configFile = path.join(configDir, "config.ini");
    fs.writeFileSync(configFile, `[common]\ndefault_profile = default\n\n[default]\nhost = 127.0.0.1\nport = ${mysqlPort}\nuser = mcp\npassword = ${password}\ndialect = mysql\n\n[pg]\ndialect = postgres\nhost = 127.0.0.1\nport = ${pgPort}\nuser = mcp\npassword = ${password}\ndatabase = app\n`);
    process.env.NODE_ENV = "test";
    process.env.ROSQL_CONFIG = configFile;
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

  it("lists both fixture profiles without a password", async () => {
    const text = await callTool("list_profiles");
    expect(JSON.parse(text)).toEqual([
      { name: "default", title: null, description: null, dialect: "mysql", host: "127.0.0.1", default: true },
      { name: "pg", title: null, description: null, dialect: "postgres", host: "127.0.0.1", default: false },
    ]);
    expect(text).not.toContain(password);
  });

  it("reads the MySQL fixture through the tools", async () => {
    expect(JSON.parse(await callTool("list_schemas"))).toContainEqual({ name: "app" });
    expect(await callTool("list_tables", { schema: "app" })).toContain("users");
    expect(JSON.parse(await callTool("describe_table", { table: "app.users" })).primary_key).toEqual(["id"]);
    expect(await callTool("run_query", { sql })).toContain("ada");
  });

  it("reads the Postgres fixture through the tools", async () => {
    const profile = "pg";
    expect(JSON.parse(await callTool("list_schemas", { profile }))).toContainEqual({ name: "app" });
    expect(await callTool("list_tables", { profile, schema: "app" })).toContain("users");
    expect(JSON.parse(await callTool("describe_table", { profile, table: "app.users" })).primary_key).toEqual(["id"]);
    expect(await callTool("run_query", { profile, sql })).toContain("ada");
  });

  it("returns the same catalog shapes on both dialects", async () => {
    const expected = [
      { name: "active_users", type: "view" },
      { name: "orders", type: "table" },
      { name: "users", type: "table" },
    ];
    expect(JSON.parse(await callTool("list_tables", { schema: "app" }))).toEqual(expected);
    expect(JSON.parse(await callTool("list_tables", { profile: "pg", schema: "app" }))).toEqual(expected);
    for (const schemas of [await callTool("list_schemas"), await callTool("list_schemas", { profile: "pg" })]) {
      for (const row of JSON.parse(schemas)) expect(Object.keys(row)).toEqual(["name"]);
      expect(schemas).not.toMatch(/information_schema|pg_catalog|performance_schema/);
    }
  });

  it("describes keys, indexes, and foreign keys on both dialects", async () => {
    for (const args of [{}, { profile: "pg" }]) {
      const described = JSON.parse(await callTool("describe_table", { ...args, table: "app.orders" }));
      expect(described.schema).toBe("app");
      expect(described.table).toBe("orders");
      expect(described.columns.map((column: { name: string }) => column.name)).toEqual(["id", "number", "user_id"]);
      expect(described.columns[1]).toMatchObject({ nullable: false, default: null, comment: "order no" });
      expect(described.primary_key).toEqual(["id"]);
      expect(described.indexes).toContainEqual({ name: "orders_number", columns: ["number"], unique: true });
      expect(described.foreign_keys).toEqual([
        { name: "orders_user", columns: ["user_id"], references: { table: "app.users", columns: ["id"] } },
      ]);
      const view = JSON.parse(await callTool("describe_table", { ...args, table: "app.active_users" }));
      expect(view.columns.map((column: { name: string }) => column.name)).toEqual(["id", "name"]);
      expect(view.primary_key).toEqual([]);
    }
  });

  it("returns the fixture row from the CLI process", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "mysql-mcp-cli-home-"));
    const result = spawnSync(
      path.join(root, "node_modules", ".bin", "tsx"),
      ["src/cli.ts", "run-query", "--profile", "pg", sql],
      {
        cwd: root,
        encoding: "utf8",
        // ROSQL_CONFIG and an empty HOME keep a repo or home config out. No NODE_ENV=test: src/cli.ts skips main() under it.
        env: {
          PATH: process.env.PATH,
          HOME: home,
          ROSQL_CONFIG: process.env.ROSQL_CONFIG,
        },
      }
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("ada");
  });
});
