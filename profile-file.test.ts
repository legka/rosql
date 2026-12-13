import { describe, it, expect } from "vitest";
import { ConnectionConfigError } from "./src/config.js";
import { randomBytes } from "node:crypto";
import { chooseConfigFile } from "./src/env.js";
import { encryptPassword, PASSWORD_KEY_ENV } from "./src/password-crypto.js";
import { formatConfigHelp, profilesFromIni } from "./src/profile-file.js";

const file = `
[common]
default_profile = local
max_rows = 1000
timeout_ms = 30000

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
    for (const key of ["host", "user", "password", "password_env", "ssl", "ssl_ca", "dialect"]) {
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

  it("requires default_profile when several profiles have no default name", () => {
    expect(() => profilesFromIni("[a]\nhost = h\n\n[b]\nhost = h\n")).toThrow("Set default_profile");
  });
});

describe("chooseConfigFile", () => {
  const primary = "/home/u/.rosql/config.ini";
  const deprecated = ["/home/u/.mysql-mcp-server/config.ini", "/home/u/.mysql-schema-mcp-server/config.ini"];

  it("prefers the rosql directory", () => {
    const chosen = chooseConfigFile(primary, deprecated, (file) => file === primary || file === deprecated[0]);
    expect(chosen).toEqual({ file: primary });
  });

  it("warns and uses the previous directory when rosql has no file", () => {
    const chosen = chooseConfigFile(primary, deprecated, (file) => file === deprecated[0]);
    expect(chosen?.file).toBe(deprecated[0]);
    expect(chosen?.warning).toContain("~/.rosql".slice(2));
    expect(chosen?.warning).toContain(primary);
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
    expect(help).toContain("timeout_ms");
    expect(help).toContain("explain_mode");
    expect(help).toContain("password_env");
    expect(help).toContain("password_base64");
    expect(help).toContain("password_encrypted");
    expect(help).toContain("~/.rosql/config.ini");
    expect(help).toMatch(/^ {2}host +profile /m);
    expect(help).toMatch(/^ {2}password_encrypted +profile /m);
    expect(help).toMatch(/^ {2}ssl_ca +profile /m);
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
