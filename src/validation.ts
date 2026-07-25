export function quoteIdentifier(name: string): string {
  return name.split('.').map(p => `\`${p}\``).join('.');
}

export const NAME_RE = /^[a-zA-Z0-9_]+$/;
export const TABLE_RE = /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)?$/;
export const NAME_MAX = 64;
export const TABLE_MAX = 128;

export function validateDatabaseName(name: string): string | null {
  if (!name) return "Database name required";
  if (name.length > NAME_MAX) return "Database name too long";
  if (!NAME_RE.test(name)) return "Invalid database name";
  return null;
}

export function validateTableName(name: string): string | null {
  if (!name) return "Table name required";
  if (name.length > TABLE_MAX) return "Table name too long";
  if (!TABLE_RE.test(name)) return "Invalid table name";
  return null;
}
