import * as fs from "fs";
import { Parser } from "node-sql-parser";

/**
 * ---------------  CONFIG / INPUTS  -----------------
 */

// -- The 10 SQL queries you provided (kept verbatim except whitespace normalized)
const sqlQueries: string[] = [
`SELECT c.session_id, COUNT(*) as trace_count, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
AND ic.organization_id = c.organization_id
AND ic.repo_id = c.repo_id
WHERE c.organization_id = "1"
AND c.repo_id = "2"
AND ic.description ILIKE '%%handcrafted luxury items%%'
GROUP BY c.session_id
ORDER BY trace_count DESC;`,

`WITH params AS (SELECT "1" AS org, "2" AS repo)
SELECT ic.description, COUNT(*) AS query_count, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
AND c.organization_id = ic.organization_id
AND c.repo_id = c.repo_id
WHERE c.organization_id = (SELECT org FROM params)
AND c.repo_id = (SELECT repo FROM params)
AND ic.cluster_type = 'input'
GROUP BY ic.description
ORDER BY query_count DESC;`,

`WITH params AS (SELECT "1" AS org, "2" AS repo)
SELECT ic.description, COUNT(*) AS query_count, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM conversations c
JOIN clusters ic 
  ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
  AND ic.cluster_type = 'input'
WHERE c.organization_id = (SELECT org FROM params)
  AND c.repo_id = (SELECT repo FROM params)
GROUP BY ic.description
ORDER BY query_count DESC;`,

`SELECT ic.description, COUNT(*) as conversation_count, AVG(c.latency) as avg_latency, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids 
FROM conversations c 
JOIN clusters ic 
  ON c.input_cluster_id = ic.cluster_id 
  AND ic.cluster_type = 'input' 
  AND c.organization_id = ic.organization_id 
  AND c.repo_id = ic.repo_id 
WHERE c.organization_id = "1" 
  AND c.repo_id = "2" 
  AND c.created_at >= '2025-11-04T11:00:00' 
  AND c.created_at <= '2025-11-05T19:00:00' 
GROUP BY ic.description 
ORDER BY conversation_count DESC;`,

`SELECT ic.description, COUNT(*) as count, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
AND ic.cluster_type = 'input'
AND c.organization_id = ic.organization_id
AND c.repo_id = ic.repo_id
WHERE c.organization_id = "1"
AND c.repo_id = "2"
AND EXISTS (
  SELECT 1 FROM jsonb_array_elements(c.substep_names) s
  WHERE s->>'substepType' = 'retrieval'
)
AND c.created_at >= '2025-11-04T11:00:00' AND c.created_at <= '2025-11-05T19:00:00'
GROUP BY ic.description
ORDER BY count DESC;`,

`SELECT ic.description AS session_type, COUNT(DISTINCT c.session_id) AS session_count, AVG(c.total_cost) AS avg_session_cost, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
AND ic.organization_id = c.organization_id
AND ic.repo_id = c.repo_id
AND ic.cluster_type = 'input'
WHERE c.organization_id = "1"
AND c.repo_id = "2"
AND c.tags @> '{"pb": 82}'
AND c.created_at >= '2025-11-04T11:00:00' AND c.created_at <= '2025-11-05T19:00:00'
GROUP BY ic.description
ORDER BY session_count DESC;`,

`SELECT ic.description AS session_type, COUNT(DISTINCT c.session_id) AS session_count, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
AND ic.organization_id = c.organization_id
AND ic.repo_id = c.repo_id
AND ic.cluster_type = 'input'
WHERE c.organization_id = "1"
AND c.repo_id = "2"
AND c.tags @> '{"pb": 82}'
AND c.created_at >= '2025-11-04T11:00:00' AND c.created_at <= '2025-11-05T19:00:00'
GROUP BY ic.description
ORDER BY session_count DESC;`,

`WITH low_clarity_sessions AS (
  SELECT ev."sessionId", AVG(evals."resultNumber") as avg_clarity
  FROM evaluations ev
  JOIN evaluators evals 
    ON evals."evaluationId" = ev.id
    AND evals."accountId" = ev."accountId"
    AND evals."repoId" = ev."repoId"
  JOIN organization_evaluator_names oen 
    ON oen.evaluator_id = evals.id
    AND oen.organization_id = "1"
  WHERE ev."accountId" = "1"
    AND ev."repoId" = "2"
    AND oen.name ILIKE '%%clarity%%'
  GROUP BY ev."sessionId"
  HAVING AVG(evals."resultNumber") < 0.5
)
SELECT 
  ic.description as session_type,
  COUNT(DISTINCT c.session_id) as session_count,
  AVG(lcs.avg_clarity) as avg_clarity_score,
  array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) as session_ids
FROM low_clarity_sessions lcs
JOIN conversations c 
  ON c.session_id = lcs."sessionId"
  AND c.organization_id = "1"
  AND c.repo_id = "2"
  AND c.created_at >= '2025-11-04T11:00:00' AND c.created_at <= '2025-11-05T19:00:00'
JOIN clusters ic 
  ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
  AND ic.cluster_type = 'input'
GROUP BY ic.description
ORDER BY session_count DESC;`,

`WITH params AS (SELECT "1" AS org, "2" AS repo, 20 AS k)
SELECT t.name, t.description, t.total_conversations, t.total_clusters, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) as trace_ids
FROM themes t
LEFT JOIN conversations c ON c.input_theme_id = t.theme_id AND c.organization_id = t.organization_id AND c.repo_id = t.repo_id
WHERE t.organization_id = (SELECT org FROM params)
AND t.repo_id = (SELECT repo FROM params)
AND t.theme_type = 'input'
AND t.is_active = true
AND (c.created_at IS NULL OR (c.created_at >= '2025-11-04T11:00:00' AND c.created_at <= '2025-11-05T19:00:00'))
GROUP BY t.theme_id, t.name, t.description, t.total_conversations, t.total_clusters
ORDER BY t.total_conversations DESC
LIMIT 20;`
];

/**
 * --------------- MIGRATION SCENARIOS (20+ realistic scenarios) ----------------
 *
 * Each scenario is an object with optional:
 * - tables: map oldTable -> newTable
 * - columns: map oldCol -> newCol
 * - tablePrefix: string to prefix table names
 * - mergeMap: map of source tables -> target table (for merges)
 * - dropColumns: array of column names to mark as removed (we'll rename to REMOVED_<col>)
 * - operatorMap: map operator string -> new operator (e.g. ILIKE -> ~~* or ~*)
 * - lowercaseIdentifiers: boolean
 * - renameCTE: map of old CTE name -> new name
 * - specialColumnMoves: map of oldCol -> { table: newTable, col: newCol } (for split/move)
 * - schemaPrefix: add schema qualification (e.g., "public.")
 * - functionRenames: map old function -> new function
 */
type Scenario = {
  name: string;
  tables?: Record<string, string>;
  columns?: Record<string, string>;
  tablePrefix?: string;
  mergeMap?: Record<string, string>;
  dropColumns?: string[];
  operatorMap?: Record<string, string>;
  lowercaseIdentifiers?: boolean;
  renameCTE?: Record<string, string>;
  specialColumnMoves?: Record<string, { table: string; col: string }>;
  schemaPrefix?: string;
  functionRenames?: Record<string, string>;
};

const scenarios: Scenario[] = [
  {
    name: "Scenario 1 - Simple table renames",
    tables: {
      conversations: "sessions",
      clusters: "cluster_groups",
      themes: "topics",
      evaluations: "assessments",
      evaluators: "reviewers",
    },
  },
  {
    name: "Scenario 2 - Column renames",
    columns: {
      session_id: "id",
      organization_id: "org_id",
      repo_id: "repo",
      trace_id: "trace",
      input_cluster_id: "input_cluster",
      created_at: "created_ts",
      total_cost: "session_cost",
    },
  },
  {
    name: "Scenario 3 - Add prefix to table names (public_...)",
    tablePrefix: "public_",
  },
  {
    name: "Scenario 4 - Merge clusters & cluster_groups -> clusters_v2",
    mergeMap: { clusters: "clusters_v2", cluster_groups: "clusters_v2" },
  },
  {
    name: "Scenario 5 - JSONB field rename & evaluator renames",
    columns: { substep_names: "steps", evaluator_results: "eval_results", tags: "labels" },
  },
  {
    name: "Scenario 6 - Drop some columns (mark as REMOVED_*)",
    dropColumns: ["total_clusters", "total_conversations", "labels"],
  },
  {
    name: "Scenario 7 - Change operators (ILIKE -> LIKE)",
    operatorMap: { ILIKE: "LIKE" },
  },
  {
    name: "Scenario 8 - Split conversations -> sessions/messages (special moves)",
    tables: { conversations: "sessions" },
    specialColumnMoves: {
      trace_id: { table: "messages", col: "trace" },
      input_theme_id: { table: "topics", col: "theme_id" },
    },
  },
  {
    name: "Scenario 9 - Lowercase identifiers & rename CTE",
    lowercaseIdentifiers: true,
    renameCTE: { low_clarity_sessions: "low_clarity_v2", params: "p" },
  },
  {
    name: "Scenario 10 - Complex: schema qualification + operator change + prefix",
    tablePrefix: "analytics_",
    operatorMap: { ILIKE: "LIKE" }, // prefer regex-match style compatible with node-sql-parser
    columns: { description: "details" },
  },
  {
    name: "Scenario 11 - Schema migration: move to public schema",
    schemaPrefix: "public.",
    columns: { description: "details", name: "title" },
  },
  {
    name: "Scenario 12 - Normalize naming: snake_case to camelCase",
    columns: {
      session_id: "sessionId",
      organization_id: "organizationId",
      repo_id: "repoId",
      created_at: "createdAt",
      input_cluster_id: "inputClusterId",
    },
  },
  {
    name: "Scenario 13 - Table consolidation: merge related tables",
    mergeMap: {
      conversations: "interactions",
      evaluations: "interactions",
    },
    columns: {
      session_id: "interactionId",
      "evaluationId": "interactionId",
    },
  },
  {
    name: "Scenario 14 - Function renaming: PostgreSQL specific functions",
    functionRenames: {
      "array_agg": "arrayAgg",
      "jsonb_array_elements": "jsonbArrayElements",
    },
    columns: { substep_names: "substeps" },
  },
  {
    name: "Scenario 15 - Add tenant isolation: prefix with tenant_id",
    tablePrefix: "tenant_",
    columns: {
      organization_id: "tenant_id",
      repo_id: "workspace_id",
    },
  },
  {
    name: "Scenario 16 - Time-based partitioning: rename date columns",
    columns: {
      created_at: "created_date",
      updated_at: "updated_date",
    },
    tables: {
      conversations: "conversations_partitioned",
    },
  },
  {
    name: "Scenario 17 - Multi-tenant schema: add schema prefix per tenant",
    schemaPrefix: "tenant_1.",
    tablePrefix: "app_",
    columns: { organization_id: "org_id" },
  },
  {
    name: "Scenario 18 - Data type migration: rename columns for type changes",
    columns: {
      total_cost: "cost_amount",
      latency: "response_time_ms",
      description: "content_summary",
    },
  },
  {
    name: "Scenario 19 - Microservices split: separate tables by domain",
    tables: {
      conversations: "chat_sessions",
      clusters: "content_clusters",
      themes: "topic_categories",
    },
    columns: {
      session_id: "chat_session_id",
      cluster_id: "content_cluster_id",
      theme_id: "topic_category_id",
    },
  },
  {
    name: "Scenario 20 - Audit trail: add audit columns",
    columns: {
      created_at: "created_at_audit",
      organization_id: "org_id_audit",
    },
    tablePrefix: "audit_",
  },
  {
    name: "Scenario 21 - Performance optimization: denormalize and rename",
    tables: {
      conversations: "conversations_denormalized",
    },
    columns: {
      input_cluster_id: "cluster_description",
      session_id: "session_uuid",
    },
    dropColumns: ["latency"],
  },
  {
    name: "Scenario 22 - Complete overhaul: prefix, schema, renames, operators",
    schemaPrefix: "prod.",
    tablePrefix: "v2_",
    tables: {
      conversations: "sessions",
      clusters: "groups",
    },
    columns: {
      session_id: "id",
      organization_id: "org",
      description: "desc",
    },
    operatorMap: { ILIKE: "LIKE", "@>": "@>" },
    renameCTE: { params: "p", low_clarity_sessions: "low_clarity" },
  },
];

/**
 * --------------- SQL PREPROCESSING ----------------
 * 
 * Preprocess PostgreSQL-specific syntax to improve compatibility with node-sql-parser
 */
function preprocessSQL(sql: string): string {
  let processed = sql;
  
  // Convert double-quoted string literals to single-quoted (PostgreSQL allows both)
  // But be careful - double quotes are also used for identifiers in PostgreSQL
  // We'll only convert when they appear in value contexts (after =, IN, etc.)
  // This is a simplified approach - in practice, you might need more sophisticated parsing
  processed = processed.replace(/"(\d+)"/g, "'$1'"); // Convert "1" -> '1' for numeric strings
  
  // Note: ILIKE, @>, array_agg, jsonb_array_elements, FILTER clauses may still cause issues
  // node-sql-parser may not fully support these PostgreSQL-specific features
  // We'll handle parsing errors gracefully
  
  return processed;
}

/**
 * --------------- AST UTILS: traversal & helpers ----------------
 */

// Initialize parser
const parser = new Parser();

// Helper utilities shared across transformations
function computeTableName(
  sc: Scenario,
  originalName: string,
  options?: { includeSchemaPrefix?: boolean; applyLowercase?: boolean }
): string {
  const includeSchemaPrefix = options?.includeSchemaPrefix ?? true;
  const applyLowercase = options?.applyLowercase ?? sc.lowercaseIdentifiers ?? false;

  let name = originalName;
  if (sc.mergeMap && sc.mergeMap[originalName]) {
    name = sc.mergeMap[originalName];
  } else if (sc.tables && sc.tables[originalName]) {
    name = sc.tables[originalName];
  }
  if (sc.tablePrefix) {
    name = `${sc.tablePrefix}${name}`;
  }
  if (includeSchemaPrefix && sc.schemaPrefix) {
    name = `${sc.schemaPrefix}${name}`;
  }
  if (applyLowercase) {
    name = name.toLowerCase();
  }
  return name;
}

function extractColumnIdentifier(columnNode: any): string | undefined {
  if (!columnNode) return undefined;
  if (typeof columnNode === "string") return columnNode;
  if (typeof columnNode?.column === "string") return columnNode.column;
  if (typeof columnNode?.value === "string") return columnNode.value;
  if (columnNode?.expr) return extractColumnIdentifier(columnNode.expr);
  return undefined;
}

// Walk recursively over AST object and call visitor(node, parentKey)
function walkAst(obj: any, visitor: (node: any, parentKey?: string) => void, parentKey?: string) {
  if (!obj || typeof obj !== "object") return;
  visitor(obj, parentKey);
  for (const k of Object.keys(obj)) {
    const child = obj[k];
    if (Array.isArray(child)) {
      child.forEach((c) => walkAst(c, visitor, k));
    } else if (typeof child === "object" && child !== null) {
      walkAst(child, visitor, k);
    }
  }
}

/**
 * --------------- MIGRATION APPLYING LOGIC ----------------
 *
 * The applyScenario function will mutate the AST in-place according to the scenario.
 * It supports:
 * - renaming table names in from clauses using scenario.tables / scenario.mergeMap
 * - prefixing table names
 * - renaming column names in column_ref nodes using scenario.columns
 * - specialColumnMoves: move certain columns to be named differently
 * - mark dropColumns by renaming them to REMOVED_<col>
 * - operatorMap: change binary_expr operator names
 * - lowercaseIdentifiers: lowercases identifiers
 * - renameCTE: rename CTEs in with clauses
 * - schemaPrefix: add schema qualification
 * - functionRenames: rename function calls
 */
function applyScenario(ast: any, sc: Scenario) {
  // Helper to maybe rename a table (supports tables map, mergeMap and prefix)
  function remapTableName(oldName: string | undefined): string | undefined {
    if (!oldName) return undefined;
    return computeTableName(sc, oldName, { includeSchemaPrefix: false, applyLowercase: false });
  }

  // Helper to remap column name
  function remapColumnName(oldCol: string | undefined): string | undefined {
    if (!oldCol) return undefined;
    if (typeof oldCol !== "string") return undefined;
    // dropColumns: mark as removed
    if (sc.dropColumns && sc.dropColumns.includes(oldCol)) return `REMOVED_${oldCol}`;
    // columns mapping
    if (sc.columns && sc.columns[oldCol]) return sc.columns[oldCol];
    // lowercase?
    if (sc.lowercaseIdentifiers) return oldCol.toLowerCase();
    return oldCol;
  }

  // Helper to get table name from alias map
  function getTableNameFromAlias(alias: string | null | undefined, fromClause: any[]): string | undefined {
    if (!alias || !fromClause) return undefined;
    const fromItem = fromClause.find((f) => f.as === alias || f.table === alias);
    return fromItem?.table;
  }

  // Main walker
  walkAst(ast, (node, parentKey) => {
    // 1) FROM clause - table references
    if (node.table && typeof node.table === "string" && (parentKey === "from" || node.as)) {
      const oldName = node.table;
      const newName = remapTableName(oldName);
      if (oldName && newName && oldName !== newName) {
        node.table = newName;
      }
      // Apply schema prefix
      if (sc.schemaPrefix && node.table && !node.table.startsWith(sc.schemaPrefix)) {
        node.table = sc.schemaPrefix + node.table;
      }
      // Lowercase
      if (sc.lowercaseIdentifiers && typeof node.table === "string") {
        node.table = node.table.toLowerCase();
      }
    }

    // 2) Column references (column_ref nodes)
    if (node.type === "column_ref") {
      const columnName = extractColumnIdentifier(node.column);
      if (columnName) {
        let finalColumn = columnName;
        // Check if this column should be moved to another table
        if (sc.specialColumnMoves && sc.specialColumnMoves[columnName]) {
          const move = sc.specialColumnMoves[columnName];
          node.table = move.table;
          finalColumn = move.col;
        } else {
          const remapped = remapColumnName(columnName);
          if (remapped) {
            if (remapped.includes(".")) {
              const [newTable, newCol] = remapped.split(".");
              node.table = newTable;
              finalColumn = newCol;
            } else {
              finalColumn = remapped;
            }
          }
        }
        if (sc.lowercaseIdentifiers) {
          if (typeof node.table === "string") node.table = node.table.toLowerCase();
          finalColumn = finalColumn.toLowerCase();
        }
        node.column = finalColumn;
      }
      // Handle table alias in column_ref
      if (node.table && ast.from) {
        const actualTable = getTableNameFromAlias(node.table, ast.from);
        if (actualTable) {
          const newTable = remapTableName(actualTable);
          if (newTable && newTable !== actualTable) {
            // Update the table reference
            node.table = newTable;
          }
        } else {
          // Direct table name
          const newTable = remapTableName(node.table);
          if (newTable && newTable !== node.table) {
            node.table = newTable;
          }
        }
      }
      // Lowercase handled above
    }

    // 3) Binary expressions - operator modification
    if (node.type === "binary_expr" && node.operator) {
      const opStr = node.operator;
      if (sc.operatorMap && sc.operatorMap[opStr]) {
        node.operator = sc.operatorMap[opStr];
      }
      if (sc.lowercaseIdentifiers && typeof node.operator === "string") {
        node.operator = node.operator.toLowerCase();
      }
    }

    // 4) Column aliases (AS clauses)
    if (node.as && typeof node.as === "string" && sc.columns) {
      const oldName = node.as;
      if (sc.columns[oldName]) {
        node.as = sc.columns[oldName];
      } else if (sc.lowercaseIdentifiers) {
        node.as = typeof oldName === "string" ? oldName.toLowerCase() : oldName;
      }
    }

    // 5) CTE rename: with clause
    if (node.type === "with" && Array.isArray(node.value)) {
      node.value.forEach((cte: any) => {
        if (cte.name && sc.renameCTE && sc.renameCTE[cte.name]) {
          cte.name = sc.renameCTE[cte.name];
        }
        if (sc.lowercaseIdentifiers && typeof cte.name === "string") {
          cte.name = cte.name.toLowerCase();
        }
      });
    }

    // 6) Function calls
    if (node.type === "function" && node.name && sc.functionRenames) {
      const funcName = typeof node.name === "string" ? node.name : node.name.name;
      if (sc.functionRenames[funcName]) {
        if (typeof node.name === "string") {
          node.name = sc.functionRenames[funcName];
        } else if (node.name.name) {
          node.name.name = sc.functionRenames[funcName];
        }
      }
    }

    // 7) GROUP BY columns
    if (parentKey === "groupby" && node.type === "column_ref") {
      const colName = extractColumnIdentifier(node.column);
      if (colName) {
        let finalCol = colName;
        const newCol = remapColumnName(colName);
        if (newCol && newCol !== colName) {
          if (newCol.includes(".")) {
            finalCol = newCol.split(".").pop() || newCol;
          } else {
            finalCol = newCol;
          }
        }
        if (sc.lowercaseIdentifiers) finalCol = finalCol.toLowerCase();
        node.column = finalCol;
      }
    }

    // 8) ORDER BY columns
    if (parentKey === "orderby" && node.expr && node.expr.type === "column_ref") {
      const colName = extractColumnIdentifier(node.expr.column);
      if (colName) {
        let finalCol = colName;
        const newCol = remapColumnName(colName);
        if (newCol && newCol !== colName) {
          if (newCol.includes(".")) {
            finalCol = newCol.split(".").pop() || newCol;
          } else {
            finalCol = newCol;
          }
        }
        if (sc.lowercaseIdentifiers) finalCol = finalCol.toLowerCase();
        node.expr.column = finalCol;
      }
    }
  });
}

/**
 * --------------- DRIVER: parse all, apply scenarios, reconstruct and validate ----------------
 */

type Result = {
  scenario: string;
  queryIndex: number;
  originalSql: string;
  reconstructedSql: string | null;
  reconstructedParseSuccess: boolean;
  parseError?: string;
};

async function runAll() {
  // Parse all original queries to ASTs (store original ASTs)
  const originalAsts: any[] = [];
  for (let i = 0; i < sqlQueries.length; i++) {
    try {
      // Try preprocessing first
      const preprocessed = preprocessSQL(sqlQueries[i]);
      const ast = parser.astify(preprocessed, { database: 'postgresql' });
      originalAsts.push(ast);
    } catch (err: any) {
      // If preprocessing fails, try original
      try {
        const ast = parser.astify(sqlQueries[i], { database: 'postgresql' });
        originalAsts.push(ast);
      } catch (err2: any) {
        console.error(`Failed to parse original query ${i}:`, err2?.message ?? err2);
        originalAsts.push(null);
      }
    }
  }

  // For each scenario, deep-clone ASTs, apply migration, deparse and re-parse to validate syntax
  const results: Result[] = [];

  for (const sc of scenarios) {
    console.log("\n\n===== Running", sc.name, "=====");
    for (let qi = 0; qi < sqlQueries.length; qi++) {
      const origAst = originalAsts[qi];
      const origSql = sqlQueries[qi];
      if (!origAst) {
        results.push({
          scenario: sc.name,
          queryIndex: qi,
          originalSql: origSql,
          reconstructedSql: null,
          reconstructedParseSuccess: false,
          parseError: "Original parse failed previously",
        });
        continue;
      }

      // Deep clone AST (JSON stringify/parse is OK for AST)
      const astCopy = JSON.parse(JSON.stringify(origAst));
      // Apply scenario mutation
      try {
        applyScenario(astCopy, sc);
      } catch (err: any) {
        results.push({
          scenario: sc.name,
          queryIndex: qi,
          originalSql: origSql,
          reconstructedSql: null,
          reconstructedParseSuccess: false,
          parseError: `applyScenario failed: ${err?.message ?? String(err)}`,
        });
        continue;
      }

      // Reconstruct SQL
      let newSql: string | null = null;
      try {
        newSql = parser.sqlify(astCopy, { database: 'postgresql' });
      } catch (err: any) {
        // deparse can throw — record it
        results.push({
          scenario: sc.name,
          queryIndex: qi,
          originalSql: origSql,
          reconstructedSql: null,
          reconstructedParseSuccess: false,
          parseError: `deparse failed: ${err?.message ?? String(err)}`,
        });
        continue;
      }

      // Validate by parsing the reconstructed SQL
      try {
        parser.astify(newSql, { database: 'postgresql' });
        results.push({
          scenario: sc.name,
          queryIndex: qi,
          originalSql: origSql,
          reconstructedSql: newSql,
          reconstructedParseSuccess: true,
        });
      } catch (err: any) {
        results.push({
          scenario: sc.name,
          queryIndex: qi,
          originalSql: origSql,
          reconstructedSql: newSql,
          reconstructedParseSuccess: false,
          parseError: `re-parse failed: ${err?.message ?? String(err)}`,
        });
      }
    } // end for each query
  } // end for each scenario

  // Print a readable summary (grouped by scenario)
  for (const sc of scenarios) {
    console.log(`\n\n===== Summary for: ${sc.name} =====`);
    const resForSc = results.filter((r) => r.scenario === sc.name);
    for (const r of resForSc) {
      console.log(`\n--- Query #${r.queryIndex + 1} ---`);
      console.log(`Original (first line): ${r.originalSql.split("\n")[0].trim()}...`);
      if (r.reconstructedSql) {
        console.log("Reconstructed SQL:\n", r.reconstructedSql);
        console.log("Re-parse success:", r.reconstructedParseSuccess ? "YES" : "NO");
      } else {
        console.log("Reconstructed SQL: <null>");
        console.log("Error:", r.parseError);
      }
      if (r.parseError && !r.reconstructedParseSuccess) console.log("Parse error:", r.parseError);
    }
  }

  // Also print a compact matrix table
  console.log("\n\n===== Compact matrix: scenario x query (parse ok?) =====");
  const header = ["Scenario / Query"].concat(sqlQueries.map((_, i) => `Q${i + 1}`));
  console.log(header.join(" | "));
  for (const sc of scenarios) {
    const row = [sc.name];
    for (let qi = 0; qi < sqlQueries.length; qi++) {
      const r = results.find((x) => x.scenario === sc.name && x.queryIndex === qi)!;
      row.push(r.reconstructedParseSuccess ? "OK" : "ERR");
    }
    console.log(row.join(" | "));
  }
}

/**
 * -------------------  Mock NEW DB SCHEMA  -------------------
 *
 * Represents your latest migrated schema (after all scenarios).
 * Each schema entry: { [tableName]: string[] of valid columns }
 */

type Schema = Record<string, string[]>;

const baseSchema: Schema = {
  conversations: [
    "session_id",
    "trace_id",
    "organization_id",
    "repo_id",
    "input_cluster_id",
    "input_theme_id",
    "created_at",
    "updated_at",
    "total_cost",
    "substep_names",
    "tags",
    "latency"
  ],
  clusters: [
    "cluster_id",
    "description",
    "organization_id",
    "repo_id",
    "cluster_type"
  ],
  themes: [
    "theme_id",
    "name",
    "description",
    "total_conversations",
    "total_clusters",
    "theme_type",
    "organization_id",
    "repo_id",
    "is_active"
  ],
  evaluations: [
    "id",
    "sessionId",
    "accountId",
    "repoId"
  ],
  evaluators: [
    "id",
    "evaluationId",
    "accountId",
    "repoId",
    "resultNumber"
  ],
  organization_evaluator_names: [
    "id",
    "organization_id",
    "evaluator_id",
    "name"
  ],
  conversations_tags: [
    "session_id",
    "tag"
  ],
  low_clarity_sessions: [
    "sessionId",
    "avg_clarity"
  ],
  params: [
    "org",
    "repo",
    "k"
  ]
};

function cloneSchema(schema: Schema): Schema {
  const result: Schema = {};
  for (const [table, columns] of Object.entries(schema)) {
    result[table] = [...columns];
  }
  return result;
}

function addColumnsToSchema(schema: Schema, tableName: string, columns: string[]) {
  if (!schema[tableName]) {
    schema[tableName] = [];
  }
  const existing = new Set(schema[tableName]);
  for (const column of columns) {
    if (!existing.has(column)) {
      schema[tableName].push(column);
    }
  }
}

function buildSchemaForScenario(sc: Scenario): Schema {
  const schema = cloneSchema(baseSchema);
  const lowercase = sc.lowercaseIdentifiers ?? false;

  for (const [originalTable, columns] of Object.entries(baseSchema)) {
    const transformedTable = computeTableName(sc, originalTable, {
      includeSchemaPrefix: true,
      applyLowercase: lowercase
    });

    for (const column of columns) {
      if (sc.specialColumnMoves && sc.specialColumnMoves[column]) {
        const move = sc.specialColumnMoves[column];
        const destinationTable = computeTableName(sc, move.table, {
          includeSchemaPrefix: true,
          applyLowercase: lowercase
        });
        let destinationColumn = move.col;
        if (sc.columns && sc.columns[destinationColumn]) {
          destinationColumn = sc.columns[destinationColumn];
        }
        if (sc.dropColumns && sc.dropColumns.includes(destinationColumn)) {
          destinationColumn = `REMOVED_${destinationColumn}`;
        }
        if (sc.lowercaseIdentifiers) {
          destinationColumn = destinationColumn.toLowerCase();
        }
        addColumnsToSchema(schema, destinationTable, [destinationColumn]);
        continue;
      }

      let newColumn = column;
      if (sc.dropColumns && sc.dropColumns.includes(column)) {
        newColumn = `REMOVED_${column}`;
      } else if (sc.columns && sc.columns[column]) {
        newColumn = sc.columns[column];
      }

      if (sc.lowercaseIdentifiers) {
        newColumn = newColumn.toLowerCase();
      }

      addColumnsToSchema(schema, transformedTable, [newColumn]);
    }

    if (transformedTable !== originalTable) {
      delete schema[originalTable];
    }
  }

  return schema;
}

/**
 * -------------------  SEMANTIC VERIFICATION  -------------------
 */

type SemanticCheck = {
  tablesUsed: string[];
  columnsUsed: string[];
  missingTables: string[];
  missingColumns: string[];
};

function verifySemantics(ast: any, schema: Record<string, string[]>): SemanticCheck {
  const tablesUsed = new Set<string>();
  const columnsUsed = new Set<string>();
  const missingTables = new Set<string>();
  const missingColumns = new Set<string>();
  const columnAliases = new Set<string>();
  const cteNames = new Set<string>();

  walkAst(ast, (node) => {
    if (node.as && typeof node.as === "string") {
      columnAliases.add(node.as);
    }

    if (node.type === "with" && Array.isArray(node.value)) {
      node.value.forEach((cte: any) => {
        if (cte.name && typeof cte.name === "string") {
          columnAliases.add(cte.name); // treat CTE name as alias to avoid false positives
          cteNames.add(cte.name);
        }
      });
    }

    // Extract table names from FROM clause
    if (node.table && typeof node.table === "string" && (node.as || node.db)) {
      const tableName = node.table;
      if (cteNames.has(tableName)) {
        tablesUsed.add(tableName);
        return;
      }
      tablesUsed.add(tableName);
      if (!schema[tableName]) {
        // Try without schema prefix
        const tableOnly = tableName.split(".").pop();
        if (tableOnly && !schema[tableOnly]) {
          missingTables.add(tableName);
        }
      }
    }

    // Extract column references
    if (node.type === "column_ref") {
      const colName = extractColumnIdentifier(node.column);
      const tableName = node.table;
      if (colName) {
        if (columnAliases.has(colName)) {
          return;
        }
        const fullColName = tableName ? `${tableName}.${colName}` : colName;
        columnsUsed.add(fullColName);
        
        if (tableName) {
          const table = schema[tableName] || schema[tableName.split(".").pop() || ""];
          if (table && !table.includes(colName)) {
            missingColumns.add(fullColName);
          }
        } else {
          // Unqualified column - check all tables
          const found = Object.values(schema).some(cols => cols.includes(colName));
          if (!found) {
            missingColumns.add(colName);
          }
        }
      }
    }
  });

  return {
    tablesUsed: Array.from(tablesUsed),
    columnsUsed: Array.from(columnsUsed),
    missingTables: Array.from(missingTables),
    missingColumns: Array.from(missingColumns),
  };
}

/**
 * -------------------  CHANGE REPORT GENERATION  -------------------
 */

type ChangeRecord = {
  scenario: string;
  queryIndex: number;
  appliedChanges: string[];
  semanticIssues: { missingTables: string[]; missingColumns: string[] };
  validSQL: boolean;
};

async function runAllWithReports() {
  const reports: ChangeRecord[] = [];

  // First parse all original queries
  const originalAsts: any[] = [];
  for (let i = 0; i < sqlQueries.length; i++) {
    try {
      // Try preprocessing first
      const preprocessed = preprocessSQL(sqlQueries[i]);
      originalAsts.push(parser.astify(preprocessed, { database: 'postgresql' }));
    } catch (err: any) {
      // If preprocessing fails, try original
      try {
        originalAsts.push(parser.astify(sqlQueries[i], { database: 'postgresql' }));
      } catch (err2: any) {
        console.error(`❌ Failed to parse Query ${i + 1}:`, err2.message);
        originalAsts.push(null);
      }
    }
  }

  // Iterate scenarios
  for (const sc of scenarios) {
    console.log(`\n\n===== Running ${sc.name} =====`);

    const scenarioSchema = buildSchemaForScenario(sc);

    for (let qi = 0; qi < sqlQueries.length; qi++) {
      const baseAst = originalAsts[qi];
      if (!baseAst) continue;
      const astCopy = JSON.parse(JSON.stringify(baseAst));

      // Record what was applied
      const appliedChanges: string[] = [];
      if (sc.tables) appliedChanges.push(`Tables renamed: ${Object.entries(sc.tables).map(([a,b]) => `${a}->${b}`).join(", ")}`);
      if (sc.columns) appliedChanges.push(`Columns renamed: ${Object.entries(sc.columns).map(([a,b]) => `${a}->${b}`).join(", ")}`);
      if (sc.tablePrefix) appliedChanges.push(`Prefix added: ${sc.tablePrefix}`);
      if (sc.mergeMap) appliedChanges.push(`Merged: ${Object.entries(sc.mergeMap).map(([a,b]) => `${a}->${b}`).join(", ")}`);
      if (sc.dropColumns) appliedChanges.push(`Dropped: ${sc.dropColumns.join(", ")}`);
      if (sc.operatorMap) appliedChanges.push(`Operators changed: ${Object.keys(sc.operatorMap).join(", ")}`);
      if (sc.lowercaseIdentifiers) appliedChanges.push("Identifiers lowercased");
      if (sc.renameCTE) appliedChanges.push(`CTEs renamed: ${Object.entries(sc.renameCTE).map(([a,b]) => `${a}->${b}`).join(", ")}`);
      if (sc.schemaPrefix) appliedChanges.push(`Schema prefix: ${sc.schemaPrefix}`);
      if (sc.functionRenames) appliedChanges.push(`Functions renamed: ${Object.entries(sc.functionRenames).map(([a,b]) => `${a}->${b}`).join(", ")}`);

      // Apply AST mutations
      applyScenario(astCopy, sc);

      // Deparse + verify syntax
      let validSQL = false;
      let reconstructedSQL = "";
      try {
        reconstructedSQL = parser.sqlify(astCopy, { database: 'postgresql' });
        parser.astify(reconstructedSQL, { database: 'postgresql' });
        validSQL = true;
      } catch (err) {
        validSQL = false;
      }

      // Perform semantic verification
      const semantics = verifySemantics(astCopy, scenarioSchema);

      reports.push({
        scenario: sc.name,
        queryIndex: qi,
        appliedChanges,
        semanticIssues: {
          missingTables: semantics.missingTables,
          missingColumns: semantics.missingColumns,
        },
        validSQL,
      });
    }
  }

  // ✅ Print summary
  console.log(`\n\n===== 🧩 MIGRATION VALIDATION REPORT =====`);
  for (const r of reports) {
    console.log(`\n--- ${r.scenario} / Query #${r.queryIndex + 1} ---`);
    console.log(`Applied: ${r.appliedChanges.join("; ")}`);
    console.log(`SQL Valid: ${r.validSQL ? "✅" : "❌"}`);
    if (r.semanticIssues.missingTables.length || r.semanticIssues.missingColumns.length) {
      console.log(`⚠ Semantic Issues:`);
      if (r.semanticIssues.missingTables.length)
        console.log(`  Missing tables: ${r.semanticIssues.missingTables.join(", ")}`);
      if (r.semanticIssues.missingColumns.length)
        console.log(`  Missing columns: ${r.semanticIssues.missingColumns.join(", ")}`);
    } else {
      console.log(`Semantic check: ✅ all references exist`);
    }
  }

  // ✅ Write JSON report
  fs.writeFileSync("migration_report.json", JSON.stringify(reports, null, 2));
  console.log(`\n🗂  Detailed report saved → migration_report.json`);
}

// replace runAll() call with:
runAllWithReports().catch(console.error);
