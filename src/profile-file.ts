import fs from "fs";
import os from "os";
import path from "path";
import { CONFIG_DIR, configHome, logVerbose } from "./env.js";
import { decryptPassword, keyFromEnv, PASSWORD_KEY_ENV, PasswordCryptoError } from "./password-crypto.js";
import {
  ConnectionConfigError,
  parseConnectionLimit,
  parseDialect,
  parseIdleTimeout,
  parseQueryExplainMode,
  parseQueryMaxBytes,
  parseQueryMaxExplainRows,
  parseQueryMaxLength,
  parseQueryMaxOffset,
  parseQueryMaxRows,
  parseQueryTimeoutMs,
  type ConnectionProfile,
  type QueryConfig,
} from "./config.js";

export type FieldScope = "common" | "profile" | "both";

export interface ConfigField {
  key: string;
  scope: FieldScope;
  /** Shown by `mysql-mcp-cli help`. */
  defaultText: string;
  description: string;
}

export const CONFIG_FIELDS: ConfigField[] = [
  { key: "default_profile", scope: "common", defaultText: "the profile named default, otherwise the only profile", description: "Profile used when a call omits the profile" },
  { key: "title", scope: "profile", defaultText: "none", description: "Human-readable name" },
  { key: "description", scope: "profile", defaultText: "none", description: "Human-readable description" },
  { key: "dialect", scope: "profile", defaultText: "mysql", description: "mysql or postgres (postgresql is accepted)" },
  { key: "host", scope: "profile", defaultText: "localhost", description: "Database host" },
  { key: "port", scope: "profile", defaultText: "3306 for mysql, 5432 for postgres", description: "Database port" },
  { key: "database", scope: "profile", defaultText: "postgres on Postgres profiles", description: "Database name. MySQL profiles ignore it" },
  { key: "user", scope: "profile", defaultText: "none", description: "Login user" },
  { key: "password", scope: "profile", defaultText: "none", description: "Login password. Set only one password source" },
  { key: "password_env", scope: "profile", defaultText: "none", description: "Name of an environment variable that holds the password" },
  { key: "password_base64", scope: "profile", defaultText: "none", description: "Standard base64 of the UTF-8 password" },
  { key: "password_encrypted", scope: "profile", defaultText: "none", description: "v1: AES-256-GCM token from rosql encrypt-password" },
  { key: "password_key_env", scope: "profile", defaultText: "ROSQL_KEY", description: "Environment variable holding the base64 32-byte key for password_encrypted" },
  { key: "ssl", scope: "profile", defaultText: "false", description: "true enables TLS" },
  { key: "ssl_ca", scope: "profile", defaultText: "none", description: "CA certificate file. Required when ssl is true and verification is on" },
  { key: "ssl_reject_unauthorized", scope: "profile", defaultText: "true", description: "false skips server certificate verification" },
  { key: "max_connections", scope: "both", defaultText: "3", description: "Maximum connections in the pool, capped at 100" },
  { key: "idle_timeout_ms", scope: "both", defaultText: "300000", description: "Close an idle pool after this many milliseconds, minimum 10000, capped at 86400000" },
  { key: "query_timeout_ms", scope: "both", defaultText: "30000", description: "Per-query timeout in milliseconds, capped at 300000" },
  { key: "max_rows", scope: "both", defaultText: "1000", description: "Maximum rows returned, capped at 100000" },
  { key: "max_result_bytes", scope: "both", defaultText: "1048576", description: "Maximum JSON result size in bytes, capped at 10485760" },
  { key: "max_sql_length", scope: "both", defaultText: "16384", description: "Maximum SQL length in characters, capped at 1048576" },
  { key: "max_explain_rows", scope: "both", defaultText: "1000000", description: "Reject or warn when the plan estimates more rows, capped at 100000000" },
  { key: "explain_mode", scope: "both", defaultText: "reject", description: "reject or warn for a full scan or a plan over max_explain_rows" },
  { key: "max_offset", scope: "both", defaultText: "100000", description: "Maximum OFFSET, capped at 1000000" },
];

const FIELD_BY_KEY = new Map(CONFIG_FIELDS.map((field) => [field.key, field]));

/** Keys renamed in 3.1. An old key never loads; the message names the new one. */
const RENAMED_KEYS: Record<string, string> = {
  connection_limit: "max_connections",
  timeout_ms: "query_timeout_ms",
  max_bytes: "max_result_bytes",
  max_length: "max_sql_length",
};

export interface RuntimeConfig {
  profiles: ConnectionProfile[];
  defaultName: string;
}

/** The profile fields that are safe to show a caller. Never a password, user, port, database, or TLS setting. */
export interface ProfileSummary {
  name: string;
  title: string | null;
  description: string | null;
  dialect: ConnectionProfile["dialect"];
  host: string;
  default: boolean;
}

/** Builds each summary field by field, so a field added to a profile later is not shown by accident. */
export function summarizeProfiles(runtime: RuntimeConfig): ProfileSummary[] {
  return runtime.profiles.map((profile) => ({
    name: profile.name,
    title: profile.title ?? null,
    description: profile.description ?? null,
    dialect: profile.dialect,
    host: profile.host,
    default: profile.name === runtime.defaultName,
  }));
}

interface RawSection {
  name: string;
  values: Record<string, string>;
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote)) return value.slice(1, -1);
  }
  return value;
}

/** Parses `[section]` / `key = value`. Full-line `#` and `;` comments. */
export function parseProfileIni(text: string): RawSection[] {
  const sections: RawSection[] = [];
  let current: RawSection | undefined;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const where = `line ${i + 1}`;
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const header = /^\[([A-Za-z][A-Za-z0-9_]*)\]$/.exec(line);
    if (header) {
      const name = header[1].toLowerCase();
      if (sections.some((section) => section.name === name)) {
        throw new ConnectionConfigError(`Duplicate section [${name}] at ${where}`);
      }
      current = { name, values: {} };
      sections.push(current);
      continue;
    }
    const entry = /^([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!entry) throw new ConnectionConfigError(`Invalid config ${where}`);
    if (!current) throw new ConnectionConfigError(`Setting ${entry[1]} is outside a section at ${where}`);
    const key = entry[1].toLowerCase();
    if (Object.prototype.hasOwnProperty.call(current.values, key)) {
      throw new ConnectionConfigError(`Duplicate setting ${key} in [${current.name}]`);
    }
    current.values[key] = unquote(entry[2].trim());
  }
  return sections;
}

function assertKnown(section: string, values: Record<string, string>) {
  const scope = section === "common" ? "common" : "profile";
  for (const key of Object.keys(values)) {
    const field = FIELD_BY_KEY.get(key);
    const renamed = RENAMED_KEYS[key];
    if (renamed) throw new ConnectionConfigError(`Setting "${key}" in [${section}] was renamed to ${renamed}`);
    if (!field || (field.scope !== "both" && field.scope !== scope)) {
      throw new ConnectionConfigError(`Unknown setting "${key}" in [${section}]`);
    }
  }
}

function parseBool(raw: string | undefined, key: string, fallback: boolean): boolean {
  if (raw === undefined || raw === "") return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new ConnectionConfigError(`${key} must be true or false`);
}

function queryFrom(bag: Record<string, string | undefined>): QueryConfig {
  if (bag.explain_mode !== undefined && bag.explain_mode !== "reject" && bag.explain_mode !== "warn") {
    throw new ConnectionConfigError(`explain_mode must be reject or warn`);
  }
  return {
    maxRows: parseQueryMaxRows(bag.max_rows),
    timeoutMs: parseQueryTimeoutMs(bag.query_timeout_ms),
    maxBytes: parseQueryMaxBytes(bag.max_result_bytes),
    maxLength: parseQueryMaxLength(bag.max_sql_length),
    maxExplainRows: parseQueryMaxExplainRows(bag.max_explain_rows),
    explainMode: parseQueryExplainMode(bag.explain_mode),
    maxOffset: parseQueryMaxOffset(bag.max_offset),
  };
}

function sslFrom(bag: Record<string, string | undefined>): object | undefined {
  const enabled = parseBool(bag.ssl, "ssl", false);
  const rejectUnauthorized = parseBool(bag.ssl_reject_unauthorized, "ssl_reject_unauthorized", true);
  if (!enabled) return undefined;
  if (!bag.ssl_ca && rejectUnauthorized) {
    throw new ConnectionConfigError("ssl=true requires ssl_ca when ssl_reject_unauthorized is true");
  }
  return {
    ca: bag.ssl_ca ? fs.readFileSync(bag.ssl_ca) : undefined,
    rejectUnauthorized,
  };
}

function decodePasswordBase64(raw: string): string {
  if (!raw) throw new ConnectionConfigError("password_base64 must not be empty");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 === 1) {
    throw new ConnectionConfigError("password_base64 is not valid base64");
  }
  if (raw.includes("=") && raw.length % 4 !== 0) {
    throw new ConnectionConfigError("password_base64 is not valid base64");
  }
  const decoded = Buffer.from(raw, "base64");
  const given = raw.replace(/=+$/, "");
  const canonical = decoded.toString("base64").replace(/=+$/, "");
  if (given !== canonical) throw new ConnectionConfigError("password_base64 is not valid base64");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(decoded);
  } catch {
    throw new ConnectionConfigError("password_base64 must decode to UTF-8");
  }
}

const PASSWORD_SOURCES = ["password", "password_env", "password_base64", "password_encrypted"] as const;

function passwordFrom(bag: Record<string, string | undefined>, env: Record<string, string | undefined>): string | undefined {
  const sources = PASSWORD_SOURCES.filter((key) => bag[key] !== undefined);
  if (sources.length > 1) {
    throw new ConnectionConfigError("Set only one of password, password_env, password_base64, and password_encrypted");
  }
  if (bag.password_env !== undefined) {
    if (!bag.password_env) throw new ConnectionConfigError("password_env must name an environment variable");
    return env[bag.password_env];
  }
  if (bag.password_base64 !== undefined) return decodePasswordBase64(bag.password_base64);
  if (bag.password_encrypted !== undefined) {
    const envName = bag.password_key_env || PASSWORD_KEY_ENV;
    try {
      return decryptPassword(bag.password_encrypted, keyFromEnv(env, envName));
    } catch (error) {
      if (error instanceof PasswordCryptoError) throw new ConnectionConfigError(error.message);
      throw error;
    }
  }
  return bag.password;
}

function parsePort(raw: string | undefined, dialect: ReturnType<typeof parseDialect>): number {
  if (raw === undefined || raw === "") return dialect === "postgres" ? 5432 : 3306;
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0 || num > 65535) {
    throw new ConnectionConfigError("port must be an integer from 1 to 65535");
  }
  return num;
}

function profileFromBag(name: string, bag: Record<string, string | undefined>, env: Record<string, string | undefined>): ConnectionProfile {
  const dialect = parseDialect(bag.dialect);
  const database = bag.database;
  return {
    name,
    title: bag.title,
    description: bag.description,
    dialect,
    host: bag.host || "localhost",
    port: parsePort(bag.port, dialect),
    database: dialect === "postgres" ? database || "postgres" : database,
    user: bag.user,
    password: passwordFrom(bag, env),
    connectionLimit: parseConnectionLimit(bag.max_connections),
    idleTimeoutMs: parseIdleTimeout(bag.idle_timeout_ms),
    query: queryFrom(bag),
    resolvedSsl: sslFrom(bag),
  };
}

export function profilesFromIni(text: string, env: Record<string, string | undefined> = process.env): RuntimeConfig {
  const sections = parseProfileIni(text);
  const common = sections.find((section) => section.name === "common");
  const profiles = sections.filter((section) => section.name !== "common");
  if (profiles.length === 0) throw new ConnectionConfigError("Config file has no profiles");
  if (common) assertKnown("common", common.values);
  for (const section of profiles) assertKnown(section.name, section.values);
  const commonValues = { ...(common?.values ?? {}) };
  const requestedDefault = commonValues.default_profile;
  delete commonValues.default_profile;

  const built = profiles.map((section) => {
    const bag: Record<string, string | undefined> = { ...commonValues, ...section.values };
    return profileFromBag(section.name, bag, env);
  });

  let defaultName = requestedDefault?.toLowerCase();
  if (defaultName) {
    if (!built.some((profile) => profile.name === defaultName)) {
      throw new ConnectionConfigError(`default_profile "${requestedDefault}" does not match a profile`);
    }
  } else if (built.some((profile) => profile.name === "default")) {
    defaultName = "default";
  } else if (built.length === 1) {
    defaultName = built[0].name;
  } else {
    throw new ConnectionConfigError("Set default_profile in [common]");
  }
  return { profiles: built, defaultName };
}

function explicitConfigPath(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name];
  if (!value) return undefined;
  if (!fs.existsSync(value)) throw new ConnectionConfigError(`Config file not found: ${value}`);
  return value;
}

/** `ROSQL_CONFIG`, then `./.rosql/config.ini`, then `~/.rosql/config.ini`. Nothing else is searched. */
export function resolveConfigFile(
  env: Record<string, string | undefined>,
  cwd = process.cwd(),
  home = os.homedir(),
): string | undefined {
  const explicit = explicitConfigPath(env, "ROSQL_CONFIG");
  if (explicit) return explicit;
  if (env.NODE_ENV === "test") return undefined;
  for (const file of [path.join(cwd, CONFIG_DIR, "config.ini"), path.join(configHome(home), "config.ini")]) {
    if (fs.existsSync(file)) return file;
  }
  return undefined;
}

export const MISSING_CONFIG_FILE = "No config file found. Add ./.rosql/config.ini or ~/.rosql/config.ini, or set ROSQL_CONFIG.";

/** Profiles from the config file. A missing file is an error. */
export function loadRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
  locations: { cwd?: string; home?: string } = {},
): RuntimeConfig {
  const file = resolveConfigFile(env, locations.cwd ?? process.cwd(), locations.home ?? os.homedir());
  if (!file) throw new ConnectionConfigError(MISSING_CONFIG_FILE);
  logVerbose(`config file: ${file}`);
  return profilesFromIni(fs.readFileSync(file, "utf8"), env);
}

export function formatConfigHelp(): string {
  const lines = [
    "Config file reference",
    "",
    "A config file is required. ROSQL_CONFIG names it. Otherwise ./.rosql/config.ini is used",
    "when it exists, otherwise ~/.rosql/config.ini.",
    "password_env reads ROSQL_ENV, or .env in the config file's directory.",
    "",
    "[common] is reserved. It holds default_profile and shared defaults.",
    "Every other section is a profile. The section name is the profile name.",
    "Login settings (dialect through ssl_reject_unauthorized below) belong on the profile.",
    "A profile replaces only the shared keys it sets.",
    "A call that omits the profile uses default_profile.",
    "",
    "Example:",
    "[common]",
    "default_profile = local",
    "max_rows = 1000",
    "",
    "[local]",
    "title = Local MySQL",
    "description = Read-only account on this machine",
    "dialect = mysql",
    "host = localhost",
    "user = mcp_user",
    "password_env = MYSQL_PASSWORD",
    "",
    "Parameters:",
  ];
  for (const field of CONFIG_FIELDS) {
    lines.push(`  ${field.key.padEnd(24)} ${field.scope.padEnd(8)} ${field.description}. Default: ${field.defaultText}.`);
  }
  return lines.join("\n");
}
