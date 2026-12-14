export const NAME_RE = /^[a-zA-Z0-9_]+$/;
export const NAME_MAX = 64;

/** A schema is a MySQL database or a Postgres schema. */
export function validateSchemaName(name: string): string | null {
  if (!name) return "Schema name required";
  if (name.length > NAME_MAX) return "Schema name too long";
  if (!NAME_RE.test(name)) return "Invalid schema name";
  return null;
}

export const TABLE_FORMAT = "Table must be schema.table";

/** Splits `schema.table`. Returns an error message for anything else. */
export function parseQualifiedTable(name: string): { schema: string; table: string } | string {
  if (!name) return "Table name required";
  const parts = name.split(".");
  if (parts.length !== 2) return TABLE_FORMAT;
  const [schema, table] = parts;
  if (validateSchemaName(schema) || table.length > NAME_MAX || !NAME_RE.test(table)) return TABLE_FORMAT;
  return { schema, table };
}
