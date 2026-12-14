import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConnectionConfigError } from "./src/config.js";
import { randomBytes } from "node:crypto";
import { loadProjectEnv } from "./src/env.js";
import { encryptPassword, PASSWORD_KEY_ENV } from "./src/password-crypto.js";
import { formatConfigHelp, loadRuntimeConfig, profilesFromIni, resolveConfigFile, summarizeProfiles } from "./src/profile-file.js";

const file = `
[common]
default_profile = local
max_rows = 1000
query_timeout_ms = 30000

[local]
title = Local MySQL
description = Read-only account on this machine
dialect = mysql
host = db.local
user = mcp_user
password_env = MYSQL_PASSWORD

[pg1]
title = App Postgres
description = Production app database
dialect = postgres
host = pg.internal
database = app
user = mcp_user
password = secret
max_rows = 100
`;

describe("profilesFromIni", () => {
  const loaded = () => profilesFromIni(file, { MYSQL_PASSWORD: "from-env" });

  it("uses common defaults and lets a profile replace one key", () => {
    const { profiles, defaultName } = loaded();
    expect(defaultName).toBe("local");
    const local = profiles.find((profile) => profile.name === "local");
    const pg1 = profiles.find((profile) => profile.name === "pg1");
    expect(local?.query.maxRows).toBe(1000);
    expect(local?.query.timeoutMs).toBe(30000);
    expect(pg1?.query.maxRows).toBe(100);
    expect(pg1?.query.timeoutMs).toBe(30000);
  });

  it("keeps the section id and stores title and description", () => {
    const pg1 = loaded().profiles.find((profile) => profile.name === "pg1");
    expect(pg1).toMatchObject({
      title: "App Postgres",
      description: "Production app database",
      dialect: "postgres",
      database: "app",
      port: 5432,
      password: "secret",
    });
  });

  it("reads password_env from the environment", () => {
    const local = loaded().profiles.find((profile) => profile.name === "local");
    expect(local?.password).toBe("from-env");
  });

  it("does not expose common as a profile", () => {
    expect(loaded().profiles.map((profile) => profile.name)).toEqual(["local", "pg1"]);
  });

  it("rejects an unknown setting", () => {
    expect(() => profilesFromIni("[local]\nfoo = 1\n")).toThrow(ConnectionConfigError);
    expect(() => profilesFromIni("[local]\nfoo = 1\n")).toThrow('Unknown setting "foo"');
  });

  it("rejects connection settings in common", () => {
    for (const key of ["host", "user", "password", "password_env", "ssl", "ssl_ca", "ssl_reject_unauthorized", "dialect"]) {
      expect(() => profilesFromIni(`[common]\n${key} = x\n\n[local]\nhost = h\n`)).toThrow(
        `Unknown setting "${key}" in [common]`
      );
    }
  });

  it("rejects setting more than one password source", () => {
    expect(() => profilesFromIni("[local]\npassword = a\npassword_env = B\n")).toThrow(
      "Set only one of password, password_env, password_base64, and password_encrypted"
    );
    expect(() => profilesFromIni("[local]\npassword = a\npassword_base64 = YQ==\n")).toThrow(
      "Set only one of password, password_env, password_base64, and password_encrypted"
    );
  });

  it("decodes password_base64 as UTF-8", () => {
    const profile = profilesFromIni("[local]\npassword_base64 = c2VjcmV0\n").profiles[0];
    expect(profile.password).toBe("secret");
  });

  it("rejects invalid password_base64", () => {
    expect(() => profilesFromIni("[local]\npassword_base64 = not base64!\n")).toThrow(
      "password_base64 is not valid base64"
    );
  });

  it("fails on a renamed limit key and names the new key", () => {
    const renamed = { connection_limit: "max_connections", timeout_ms: "query_timeout_ms", max_bytes: "max_result_bytes", max_length: "max_sql_length" };
    for (const [old, next] of Object.entries(renamed)) {
      expect(() => profilesFromIni(`[common]\n${old} = 5000\n\n[a]\nhost = h\n`)).toThrow(`"${old}" in [common] was renamed to ${next}`);
      expect(() => profilesFromIni(`[a]\nhost = h\n${old} = 5000\n`)).toThrow(`was renamed to ${next}`);
    }
  });

  it("reads the renamed limit keys", () => {
    const [profile] = profilesFromIni(
      "[a]\nhost = h\nmax_connections = 7\nquery_timeout_ms = 5000\nmax_result_bytes = 4096\nmax_sql_length = 2000\n",
    ).profiles;
    expect(profile.connectionLimit).toBe(7);
    expect(profile.query).toMatchObject({ timeoutMs: 5000, maxBytes: 4096, maxLength: 2000 });
  });

  it("requires default_profile when several profiles have no default name", () => {
    expect(() => profilesFromIni("[a]\nhost = h\n\n[b]\nhost = h\n")).toThrow("Set default_profile");
  });
});

describe("summarizeProfiles", () => {
  it("lists only the public fields and marks the default_profile", () => {
    const summaries = summarizeProfiles(profilesFromIni(file, { MYSQL_PASSWORD: "from-env" }));
    expect(summaries).toEqual([
      { name: "local", title: "Local MySQL", description: "Read-only account on this machine", dialect: "mysql", host: "db.local", default: true },
      { name: "pg1", title: "App Postgres", description: "Production app database", dialect: "postgres", host: "pg.internal", default: false },
    ]);
  });

  it("uses null for an unset title and description", () => {
    const [summary] = summarizeProfiles(profilesFromIni("[only]\nhost = h\n"));
    expect(summary).toEqual({ name: "only", title: null, description: null, dialect: "mysql", host: "h", default: true });
  });

  it("leaves out the password, user, port, and database", () => {
    const text = summarizeProfiles(profilesFromIni(file, { MYSQL_PASSWORD: "from-env" }));
    const serialized = JSON.stringify(text);
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("from-env");
    expect(serialized).not.toContain("mcp_user");
    for (const summary of text) {
      expect(Object.keys(summary).sort()).toEqual(["default", "description", "dialect", "host", "name", "title"]);
    }
  });
});

describe("resolveConfigFile", () => {
  function writeIni(dir: string, host: string): string {
    const folder = path.join(dir, ".rosql");
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, "config.ini");
    fs.writeFileSync(file, `[local]\nhost = ${host}\n`);
    return file;
  }

  it("prefers ROSQL_CONFIG over MYSQL_CONFIG and the project file", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-home-"));
    const rosql = path.join(os.tmpdir(), `rosql-explicit-${process.pid}.ini`);
    const mysql = path.join(os.tmpdir(), `mysql-explicit-${process.pid}.ini`);
    fs.writeFileSync(rosql, "[local]\nhost = rosql\n");
    fs.writeFileSync(mysql, "[local]\nhost = mysql\n");
    writeIni(cwd, "project");
    writeIni(home, "home");
    const env = { ROSQL_CONFIG: rosql, MYSQL_CONFIG: mysql };
    expect(resolveConfigFile(env, cwd, home)).toBe(rosql);
    expect(loadRuntimeConfig(env, { cwd, home }).profiles[0].host).toBe("rosql");
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(rosql, { force: true });
    fs.rmSync(mysql, { force: true });
  });

  it("uses the project file ahead of the home file", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-home-"));
    writeIni(cwd, "project");
    writeIni(home, "home");
    expect(loadRuntimeConfig({}, { cwd, home }).profiles[0].host).toBe("project");
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("fails when ROSQL_CONFIG names a missing file", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    writeIni(cwd, "project");
    const missing = path.join(cwd, "missing.ini");
    expect(() => resolveConfigFile({ ROSQL_CONFIG: missing, MYSQL_CONFIG: writeIni(cwd, "mysql") }, cwd, cwd)).toThrow(
      `Config file not found: ${missing}`
    );
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it("does not read the directories used before rosql", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-home-"));
    for (const dir of [".mysql-mcp-server", ".mysql-schema-mcp-server"]) {
      fs.mkdirSync(path.join(home, dir));
      fs.writeFileSync(path.join(home, dir, "config.ini"), "[local]\nhost = old\n");
    }
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(resolveConfigFile({}, cwd, home)).toBeUndefined();
      expect(() => loadRuntimeConfig({}, { cwd, home })).toThrow(ConnectionConfigError);
      expect(err).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
      fs.rmSync(cwd, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("ignores MYSQL_CONFIG without a warning", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-home-"));
    const mysql = path.join(cwd, "other.ini");
    fs.writeFileSync(mysql, "[local]\nhost = mysql\n");
    const project = writeIni(cwd, "project");
    expect(resolveConfigFile({ MYSQL_CONFIG: mysql }, cwd, home)).toBe(project);
    expect(loadRuntimeConfig({ MYSQL_CONFIG: mysql }, { cwd, home }).profiles[0].host).toBe("project");
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("reads password_env from .env beside the config file", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-env-"));
    const configFile = path.join(dir, "config.ini");
    fs.writeFileSync(configFile, "[local]\npassword_env = APP_PW\n");
    fs.writeFileSync(path.join(dir, ".env"), "APP_PW=s3cret\n");
    const previous = process.env.APP_PW;
    const previousEnv = process.env.ROSQL_ENV;
    delete process.env.APP_PW;
    delete process.env.ROSQL_ENV;
    try {
      loadProjectEnv(configFile);
      expect(profilesFromIni(fs.readFileSync(configFile, "utf8")).profiles[0].password).toBe("s3cret");
    } finally {
      if (previous === undefined) delete process.env.APP_PW;
      else process.env.APP_PW = previous;
      if (previousEnv === undefined) delete process.env.ROSQL_ENV;
      else process.env.ROSQL_ENV = previousEnv;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("uses ROSQL_ENV instead of .env beside the config file", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-env-"));
    const configFile = path.join(dir, "config.ini");
    const other = path.join(dir, "other.env");
    fs.writeFileSync(configFile, "[local]\npassword_env = APP_PW\n");
    fs.writeFileSync(path.join(dir, ".env"), "APP_PW=beside\n");
    fs.writeFileSync(other, "APP_PW=override\n");
    const previous = process.env.APP_PW;
    delete process.env.APP_PW;
    const previousEnv = process.env.ROSQL_ENV;
    process.env.ROSQL_ENV = other;
    try {
      loadProjectEnv(configFile);
      expect(profilesFromIni(fs.readFileSync(configFile, "utf8")).profiles[0].password).toBe("override");
    } finally {
      if (previous === undefined) delete process.env.APP_PW;
      else process.env.APP_PW = previous;
      if (previousEnv === undefined) delete process.env.ROSQL_ENV;
      else process.env.ROSQL_ENV = previousEnv;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails when no config file exists", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-home-"));
    expect(() => loadRuntimeConfig({}, { cwd, home })).toThrow("No config file found");
    for (const text of ["./.rosql/config.ini", "~/.rosql/config.ini", "ROSQL_CONFIG"]) {
      expect(() => loadRuntimeConfig({}, { cwd, home })).toThrow(text);
    }
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("rejects an unknown dialect", () => {
    expect(() => profilesFromIni("[local]\ndialect = sqlite\n")).toThrow(
      'Invalid dialect "sqlite". Expected mysql or postgres'
    );
  });

  it("skips implicit files when NODE_ENV is test", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cwd-"));
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-home-"));
    writeIni(cwd, "project");
    writeIni(home, "home");
    expect(resolveConfigFile({ NODE_ENV: "test" }, cwd, home)).toBeUndefined();
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });
});

describe("formatConfigHelp", () => {
  it("shows the file structure and every parameter group", () => {
    const help = formatConfigHelp();
    expect(help).toContain("[common]");
    expect(help).toContain("default_profile = local");
    expect(help).toContain("title");
    expect(help).toContain("description");
    expect(help).toContain("max_rows");
    expect(help).toContain("query_timeout_ms");
    expect(help).toContain("explain_mode");
    expect(help).toContain("password_env");
    expect(help).toContain("password_base64");
    expect(help).toContain("password_encrypted");
    expect(help).toContain("./.rosql/config.ini");
    expect(help).toContain("~/.rosql/config.ini");
    expect(help).toContain("ROSQL_CONFIG");
    expect(help).toMatch(/^ {2}host +profile /m);
    expect(help).toMatch(/^ {2}password_encrypted +profile /m);
    expect(help).toMatch(/^ {2}ssl_ca +profile /m);
    expect(help).toMatch(/^ {2}ssl_reject_unauthorized +profile /m);
    expect(help).toMatch(/^ {2}max_rows +both /m);
  });
});

describe("password_encrypted", () => {
  const key = randomBytes(32);
  const keyB64 = key.toString("base64");

  it("round-trips a password with ROSQL_KEY", () => {
    const token = encryptPassword("secret", key);
    const profile = profilesFromIni("[local]\npassword_encrypted = " + token + "\n", {
      [PASSWORD_KEY_ENV]: keyB64,
    }).profiles[0];
    expect(profile.password).toBe("secret");
  });

  it("fails closed with the wrong key", () => {
    const token = encryptPassword("secret", key);
    const other = randomBytes(32).toString("base64");
    expect(() => profilesFromIni("[local]\npassword_encrypted = " + token + "\n", {
      [PASSWORD_KEY_ENV]: other,
    })).toThrow("password_encrypted could not be decrypted");
  });

  it("rejects password_encrypted in common", () => {
    const token = encryptPassword("secret", key);
    expect(() => profilesFromIni(
      "[common]\npassword_encrypted = " + token + "\n\n[local]\npassword = plain\n",
      { [PASSWORD_KEY_ENV]: keyB64 }
    )).toThrow('Unknown setting "password_encrypted" in [common]');
  });
});
