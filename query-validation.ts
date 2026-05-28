import pkg from 'node-sql-parser/build/mysql.js';
import { validateDatabaseName, validateTableName } from './validation.js';

const { Parser } = pkg;
const parser = new Parser();

export type ValidateSelectQueryResult =
  | { ok: true; normalisedSql: string }
  | { ok: false; reason: string };

const NAME_RE = /^[a-zA-Z0-9_]+$/;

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

export function validateSelectQuery(sql: string, maxLength: number, maxRows: number): ValidateSelectQueryResult {
  // 1. Pre-parse checks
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
  
  // Reject multiple statements: semicolons not at the very end
  // Comments are already stripped, so semicolons in string literals are the only
  // false-positive risk — the AST array check (below) is the second line of defense.
  const semiColonIndex = strippedSql.indexOf(";");
  if (semiColonIndex !== -1 && semiColonIndex < strippedSql.length - 1) {
    return { ok: false, reason: "Multiple statements are not allowed" };
  }
  
  // Legacy PROCEDURE ANALYSE / ANALYSIS check
  const upperSql = strippedSql.toUpperCase();
  if (/\bPROCEDURE\s+ANALYSE\b/.test(upperSql) || /\bPROCEDURE\s+ANALYSIS\b/.test(upperSql)) {
    return { ok: false, reason: "PROCEDURE ANALYSE is not supported" };
  }
  
  // 2. AST parsing
  let ast: any;
  try {
    ast = parser.astify(strippedSql);
  } catch (err: any) {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }
  
  if (!ast) {
    return { ok: false, reason: "Invalid or unsupported SQL" };
  }
  
  // Check for multiple statements returned as array
  if (Array.isArray(ast)) {
    if (ast.length > 1) {
      return { ok: false, reason: "Multiple statements are not allowed" };
    }
    ast = ast[0];
  }
  
  // Enforce root type must be "select"
  if (ast.type !== "select") {
    return { ok: false, reason: "Only SELECT statements are allowed" };
  }
  
  // 3. Recursive AST check for denied types and clauses
  let hasViolation = false;
  let violationReason = "";
  
  walkAst(ast, (node) => {
    if (hasViolation) return;
    
    // Check statement type
    if (node.type && typeof node.type === "string") {
      const typeLower = node.type.toLowerCase();
      if (DISALLOWED_TYPES.has(typeLower)) {
        hasViolation = true;
        violationReason = "Only SELECT statements are allowed";
        return;
      }
    }
    
    // Check INTO clauses (keyword is "OUTFILE" | "DUMPFILE" | "@"; absent on benign { position: null })
    if (node.into && node.into.keyword) {
      hasViolation = true;
      violationReason = "INTO clauses are not allowed";
      return;
    }
    
    // Check locking reads
    if (node.locking_read) {
      hasViolation = true;
      violationReason = "Locking reads (FOR UPDATE, LOCK IN SHARE MODE) are not allowed";
      return;
    }
  });
  
  if (hasViolation) {
    return { ok: false, reason: violationReason };
  }
  
  // 4. CTE collection & Table qualification cross-check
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
    if (parts.length < 3) continue;
    const dbName = parts[1] === "null" ? null : parts[1];
    const tableName = parts[2];
    
    if (cteNames.has(tableName)) {
      continue;
    }
    
    if (!dbName) {
      return { ok: false, reason: "All table references must be fully qualified (database.table)" };
    }
    
    // Validate each segment via existing helpers
    const dbErr = validateDatabaseName(dbName);
    if (dbErr) return { ok: false, reason: "All table references must be fully qualified (database.table)" };
    
    if (tableName.length > 64 || !NAME_RE.test(tableName)) {
      return { ok: false, reason: "All table references must be fully qualified (database.table)" };
    }
  }
  
  // 5. UNION validation
  let currentSelect = ast;
  while (currentSelect) {
    if (currentSelect.type !== "select") {
      return { ok: false, reason: "Only SELECT statements are allowed" };
    }
    currentSelect = currentSelect._next;
  }
  
  // 6. LIMIT policy
  if (ast.limit) {
    const limitValueObj = ast.limit.value && ast.limit.value[ast.limit.value.length - 1];
    if (limitValueObj && typeof limitValueObj.value === "number") {
      const userLimit = limitValueObj.value;
      if (userLimit > maxRows) {
        return { ok: false, reason: `Requested limit ${userLimit} exceeds maximum allowed rows (${maxRows})` };
      }
    }
  } else {
    // Apply default limit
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
  
  // Re-serialize SQL using parser.sqlify
  let normalisedSql = "";
  try {
    normalisedSql = parser.sqlify(ast);
  } catch (err) {
    return { ok: false, reason: "Failed to normalise SQL query" };
  }
  
  return {
    ok: true,
    normalisedSql
  };
}
