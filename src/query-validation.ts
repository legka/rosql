import pkg from 'node-sql-parser/build/mysql.js';
import { validateDatabaseName, validateTableName, NAME_RE, NAME_MAX } from './validation.js';

const { Parser } = pkg;
const parser = new Parser();

export type ValidateSelectQueryResult =
  | { ok: true; normalisedSql: string }
  | { ok: false; reason: string };

const DISALLOWED_TYPES = new Set([
  "insert", "update", "delete", "replace", "truncate", "create", "alter", "drop", "rename", "grant", "revoke",
  "call", "execute", "set", "use", "load", "lock", "unlock", "kill", "shutdown",
  "show", "describe", "explain", "analyze", "optimize", "repair", "checksum"
]);

/**
 * Strips block and line comments from SQL string while preserving quotes and backticks.
 */
export function stripSqlComments(sql: string): string {
  let result = "";
  let i = 0;
  let state = "NORMAL";
  while (i < sql.length) {
    const char = sql[i];
    const next = sql[i + 1] || "";
    
    if (state === "NORMAL") {
      if (char === "'") {
        state = "IN_STRING_SINGLE";
        result += char;
      } else if (char === '"') {
        state = "IN_STRING_DOUBLE";
        result += char;
      } else if (char === "`") {
        state = "IN_BACKTICK";
        result += char;
      } else if (char === "/" && next === "*") {
        state = "BLOCK_COMMENT";
        i++; // skip '*'
      } else if (char === "-" && next === "-") {
        const afterDashDash = sql[i + 2] || "";
        if (afterDashDash === "" || /\s/.test(afterDashDash)) {
          state = "LINE_COMMENT_DASH";
          i++; // skip second '-'
        } else {
          result += char;
        }
      } else if (char === "#") {
        state = "LINE_COMMENT_HASH";
      } else {
        result += char;
      }
    } else if (state === "IN_STRING_SINGLE") {
      result += char;
      if (char === "\\") {
        if (next) {
          result += next;
          i++;
        }
      } else if (char === "'") {
        state = "NORMAL";
      }
    } else if (state === "IN_STRING_DOUBLE") {
      result += char;
      if (char === "\\") {
        if (next) {
          result += next;
          i++;
        }
      } else if (char === '"') {
        state = "NORMAL";
      }
    } else if (state === "IN_BACKTICK") {
      result += char;
      if (char === "`") {
        state = "NORMAL";
      }
    } else if (state === "BLOCK_COMMENT") {
      if (char === "*" && next === "/") {
        state = "NORMAL";
        i++; // skip '/'
      }
    } else if (state === "LINE_COMMENT_DASH") {
      if (char === "\n" || char === "\r") {
        state = "NORMAL";
        result += char;
      }
    } else if (state === "LINE_COMMENT_HASH") {
      if (char === "\n" || char === "\r") {
        state = "NORMAL";
        result += char;
      }
    }
    i++;
  }
  return result;
}

function hasNonTrailingStatementSeparator(sql: string): boolean {
  let state = "NORMAL";
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    const next = sql[i + 1] || "";

    if (state === "NORMAL") {
      if (char === "'") state = "IN_STRING_SINGLE";
      else if (char === '"') state = "IN_STRING_DOUBLE";
      else if (char === "`") state = "IN_BACKTICK";
      else if (char === ";" && sql.slice(i + 1).trim().length > 0) return true;
    } else if (state === "IN_STRING_SINGLE") {
      if (char === "\\") i++;
      else if (char === "'") state = "NORMAL";
    } else if (state === "IN_STRING_DOUBLE") {
      if (char === "\\") i++;
      else if (char === '"') state = "NORMAL";
    } else if (state === "IN_BACKTICK") {
      if (char === "`") state = "NORMAL";
    }
  }
  return false;
}

const DANGEROUS_FUNCTIONS = new Set([
  "sleep",
  "benchmark",
  "load_file",
  "get_lock",
  "release_lock",
  "release_all_locks",
  "is_free_lock",
  "is_used_lock"
]);

function getFunctionName(node: any): string | null {
  if (!node || node.type !== "function") return null;
  if (typeof node.name === "string") return node.name;
  if (node.name && typeof node.name === "object") {
    if (Array.isArray(node.name.name)) {
      const parts = node.name.name.map((p: any) => p?.value).filter(Boolean);
      if (parts.length > 0) return parts.join(".");
    }
    if (typeof node.name.value === "string") return node.name.value;
  }
  return null;
}

function validateLimitNode(limitNode: any, maxRows: number, maxOffset: number): { ok: true } | { ok: false; reason: string } {
  if (!limitNode) return { ok: true };
  if (!Array.isArray(limitNode.value) || limitNode.value.length === 0 || limitNode.value.length > 2) {
    return { ok: false, reason: "Invalid or unsupported LIMIT clause" };
  }
  
  let limitVal: number | null = null;
  let offsetVal: number | null = null;
  
  if (limitNode.value.length === 1) {
    const item = limitNode.value[0];
    if (!item || item.type !== "number" || typeof item.value !== "number") {
      return { ok: false, reason: "LIMIT must be a literal number" };
    }
    limitVal = item.value;
  } else {
    const first = limitNode.value[0];
    const second = limitNode.value[1];
    if (
      !first || first.type !== "number" || typeof first.value !== "number" ||
      !second || second.type !== "number" || typeof second.value !== "number"
    ) {
      return { ok: false, reason: "LIMIT and OFFSET must be literal numbers" };
    }
    const sep = (limitNode.seperator || "").toLowerCase().trim();
    if (sep === "offset") {
      limitVal = first.value;
      offsetVal = second.value;
    } else {
      limitVal = second.value;
      offsetVal = first.value;
    }
  }
  
  if (limitVal !== null) {
    if (limitVal < 0 || !Number.isInteger(limitVal)) {
      return { ok: false, reason: "LIMIT must be a non-negative integer" };
    }
    if (limitVal > maxRows) {
      return { ok: false, reason: `Requested limit ${limitVal} exceeds maximum allowed rows (${maxRows})` };
    }
  }
  
  if (offsetVal !== null) {
    if (offsetVal < 0 || !Number.isInteger(offsetVal)) {
      return { ok: false, reason: "OFFSET must be a non-negative integer" };
    }
    if (offsetVal > maxOffset) {
      return { ok: false, reason: `Requested offset ${offsetVal} exceeds maximum allowed offset (${maxOffset})` };
    }
  }
  
  return { ok: true };
}

function walkAst(node: any, visitor: (node: any) => void) {
  if (!node || typeof node !== "object") return;
  
  if (Array.isArray(node)) {
    for (const item of node) {
      walkAst(item, visitor);
    }
  } else {
    visitor(node);
    for (const key of Object.keys(node)) {
      walkAst(node[key], visitor);
    }
  }
}

function validatePreflightSyntax(sql: string, maxLength: number): { ok: true; strippedSql: string } | { ok: false; reason: string } {
  if (sql.length > maxLength) {
    return { ok: false, reason: `SQL query exceeds maximum length of ${maxLength} bytes` };
  }

  if (/[\0\x1a]/.test(sql)) {
    return { ok: false, reason: "SQL contains invalid control characters" };
  }

  const strippedSql = stripSqlComments(sql).trim();
  if (!strippedSql) {
    return { ok: false, reason: "SQL query cannot be empty" };
  }

  if (hasNonTrailingStatementSeparator(strippedSql)) {
    return { ok: false, reason: "Multiple statements are not allowed" };
  }

  const upperSql = strippedSql.toUpperCase();
  if (/\bPROCEDURE\s+ANALYSE\b/.test(upperSql) || /\bPROCEDURE\s+ANALYSIS\b/.test(upperSql)) {
    return { ok: false, reason: "PROCEDURE ANALYSE is not supported" };
  }

  return { ok: true, strippedSql };
}

function parseAndValidateAst(strippedSql: string): { ok: true; ast: any } | { ok: false; reason: string } {
  let ast: any;
  try {
    ast = parser.astify(strippedSql);
  } catch (err: any) {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }

  if (!ast) {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }

  if (Array.isArray(ast)) {
    if (ast.length > 1) {
      return { ok: false, reason: "Multiple statements are not allowed" };
    }
    ast = ast[0];
  }

  if (ast.type !== "select") {
    return { ok: false, reason: "Only SELECT statements are allowed" };
  }

  return { ok: true, ast };
}

function validateAstSecurity(ast: any): { ok: true } | { ok: false; reason: string } {
  let hasViolation = false;
  let violationReason = "";

  walkAst(ast, (node) => {
    if (hasViolation) return;

    if (node.type && typeof node.type === "string") {
      const typeLower = node.type.toLowerCase();
      if (DISALLOWED_TYPES.has(typeLower)) {
        hasViolation = true;
        violationReason = "Only SELECT statements are allowed";
        return;
      }
    }

    if (node.into && node.into.keyword) {
      hasViolation = true;
      violationReason = "INTO clauses are not allowed";
      return;
    }

    if (node.locking_read) {
      hasViolation = true;
      violationReason = "Locking reads (FOR UPDATE, LOCK IN SHARE MODE) are not allowed";
      return;
    }

    if (node.type === "assign" || node.symbol === ":=") {
      hasViolation = true;
      violationReason = "User-variable assignments are not allowed";
      return;
    }

    if (node.type === "function") {
      const funcName = getFunctionName(node);
      if (funcName) {
        const lowerFunc = funcName.toLowerCase();
        if (DANGEROUS_FUNCTIONS.has(lowerFunc)) {
          hasViolation = true;
          violationReason = `Function ${funcName.toUpperCase()} is not allowed`;
          return;
        }
      }
    }
  });

  if (hasViolation) {
    return { ok: false, reason: violationReason };
  }
  return { ok: true };
}

function validateTableQualifications(ast: any, strippedSql: string): { ok: true } | { ok: false; reason: string } {
  const cteNames = new Set<string>();
  walkAst(ast, (node) => {
    if (node.with) {
      const withList = Array.isArray(node.with) ? node.with : [node.with];
      for (const w of withList) {
        if (w && w.name) {
          if (typeof w.name === "string") {
            cteNames.add(w.name);
          } else if (w.name.value) {
            cteNames.add(w.name.value);
          }
        }
      }
    }
  });

  let tableEntries: string[] = [];
  try {
    tableEntries = parser.tableList(strippedSql);
  } catch (err) {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }

  for (const entry of tableEntries) {
    const parts = entry.split("::");
    if (parts.length < 3) {
      return { ok: false, reason: "Malformed table reference in query parser" };
    }
    const dbName = parts[1] === "null" ? null : parts[1];
    const tableName = parts[2];

    if (cteNames.has(tableName)) {
      continue;
    }

    if (!dbName) {
      return { ok: false, reason: "All table references must be fully qualified (database.table)" };
    }

    const dbErr = validateDatabaseName(dbName);
    if (dbErr) return { ok: false, reason: "All table references must be fully qualified (database.table)" };

    if (tableName.length > NAME_MAX || !NAME_RE.test(tableName)) {
      return { ok: false, reason: "All table references must be fully qualified (database.table)" };
    }
  }

  return { ok: true };
}

function applyAndValidateLimits(ast: any, maxRows: number, maxOffset: number): { ok: true } | { ok: false; reason: string } {
  let currentSelect = ast;
  while (currentSelect) {
    if (currentSelect.type !== "select") {
      return { ok: false, reason: "Only SELECT statements are allowed" };
    }
    if (currentSelect.limit) {
      const limitCheck = validateLimitNode(currentSelect.limit, maxRows, maxOffset);
      if (limitCheck.ok === false) {
        return { ok: false, reason: limitCheck.reason };
      }
    }
    currentSelect = currentSelect._next;
  }

  if (ast._next) {
    if (ast._limit) {
      const limitCheck = validateLimitNode(ast._limit, maxRows, maxOffset);
      if (limitCheck.ok === false) {
        return { ok: false, reason: limitCheck.reason };
      }
    } else {
      ast._limit = {
        seperator: "",
        value: [
          {
            type: "number",
            value: maxRows
          }
        ]
      };
    }
  } else {
    if (ast.limit) {
      const limitCheck = validateLimitNode(ast.limit, maxRows, maxOffset);
      if (limitCheck.ok === false) {
        return { ok: false, reason: limitCheck.reason };
      }
    } else {
      ast.limit = {
        seperator: "",
        value: [
          {
            type: "number",
            value: maxRows
          }
        ]
      };
    }
  }

  return { ok: true };
}

export function validateSelectQuery(sql: string, maxLength: number, maxRows: number, maxOffset: number = 100000): ValidateSelectQueryResult {
  const preflight = validatePreflightSyntax(sql, maxLength);
  if (preflight.ok === false) return preflight;

  const astResult = parseAndValidateAst(preflight.strippedSql);
  if (astResult.ok === false) return astResult;

  const securityCheck = validateAstSecurity(astResult.ast);
  if (securityCheck.ok === false) return securityCheck;

  const tableCheck = validateTableQualifications(astResult.ast, preflight.strippedSql);
  if (tableCheck.ok === false) return tableCheck;

  const limitCheck = applyAndValidateLimits(astResult.ast, maxRows, maxOffset);
  if (limitCheck.ok === false) return limitCheck;

  let normalisedSql = "";
  try {
    normalisedSql = parser.sqlify(astResult.ast);
  } catch (err) {
    return { ok: false, reason: "Failed to normalise SQL query" };
  }

  return {
    ok: true,
    normalisedSql
  };
}
