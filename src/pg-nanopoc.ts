import fs from "fs";
// src/ast-migration-demo.ts
import { deparse } from "pgsql-parser";
import { parseQuery } from "@pg-nano/pg-parser";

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
AND c.repo_id = ic.repo_id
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
 * --------------- MIGRATION SCENARIOS (at least 10) ----------------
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
    name: "Scenario 7 - Change operators (ILIKE -> ~~* , @> keep same)",
    operatorMap: { ILIKE: "~~*", "~~*": "~~*", "~~": "~~" },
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
    operatorMap: { ILIKE: "~*" }, // prefer regex-match style
    columns: { description: "details" },
  }
];

/**
 * --------------- AST UTILS: traversal & helpers ----------------
 */

// Utility: extract a string name from a ColumnRef node (join parts with dot)
function extractColumnRefName(columnRefNode: any): string | undefined {
  if (!columnRefNode?.ColumnRef?.fields) return undefined;
  const parts = columnRefNode.ColumnRef.fields.map((p: any) => {
    // support String.sval or String.str depending on pg version
    return p.String?.sval ?? p.String?.str ?? (p.A_Star ? "*" : undefined);
  }).filter(Boolean);
  return parts.length ? parts.join(".") : undefined;
}

// Utility: set ColumnRef node parts to a dotted name (rebuild fields)
function setColumnRefName(columnRefNode: any, dottedName: string) {
  if (!columnRefNode?.ColumnRef) return;
  const parts = dottedName.split(".");
  columnRefNode.ColumnRef.fields = parts.map((p) => ({ String: { sval: p } }));
}

// Utility: extract RangeVar table name
function extractRangeVarName(node: any): string | undefined {
  if (!node?.RangeVar) return undefined;
  return node.RangeVar.relname ?? node.RangeVar.relpname ?? undefined;
}

// Utility: set RangeVar table name
function setRangeVarName(node: any, newName: string) {
  if (!node?.RangeVar) return;
  node.RangeVar.relname = newName;
}

// Walk recursively over AST object and call visitor(node, parentKey)
function walkAst(obj: any, visitor: (node: any, parentKey?: string) => void) {
  if (!obj || typeof obj !== "object") return;
  visitor(obj);
  for (const k of Object.keys(obj)) {
    const child = obj[k];
    if (Array.isArray(child)) {
      child.forEach((c) => walkAst(c, visitor));
    } else if (typeof child === "object" && child !== null) {
      walkAst(child, visitor);
    }
  }
}

/**
 * --------------- MIGRATION APPLYING LOGIC ----------------
 *
 * The applyScenario function will mutate the AST in-place according to the scenario.
 * It supports:
 * - renaming RangeVar.relname using scenario.tables / scenario.mergeMap
 * - prefixing table names
 * - renaming column names inside ColumnRef fields using scenario.columns
 * - specialColumnMoves: move certain columns to be named differently (we only change ColumnRef name to new table.col)
 * - mark dropColumns by renaming them to REMOVED_<col>
 * - operatorMap: change expr operator names (A_Expr.name[0].String.sval)
 * - lowercaseIdentifiers: lowercases String.sval for identifiers
 * - renameCTE: rename CTEs (WithClause CTE list)
 */
function applyScenario(ast: any, sc: Scenario) {
  // Helper to maybe rename a table (supports tables map, mergeMap and prefix)
  function remapTableName(oldName: string | undefined): string | undefined {
    if (!oldName) return undefined;
    // mergeMap has precedence (map sources -> target)
    if (sc.mergeMap && sc.mergeMap[oldName]) return sc.mergeMap[oldName];
    // tables mapping
    if (sc.tables && sc.tables[oldName]) return sc.tables[oldName];
    // prefix
    if (sc.tablePrefix) return sc.tablePrefix + oldName;
    return oldName;
  }

  // Helper to remap column name (simple)
  function remapColumnName(oldCol: string | undefined): string | undefined {
    if (!oldCol) return undefined;
    // dropColumns: mark as removed
    if (sc.dropColumns && sc.dropColumns.includes(oldCol)) return `REMOVED_${oldCol}`;
    // columns mapping
    if (sc.columns && sc.columns[oldCol]) return sc.columns[oldCol];
    // specialColumnMoves: if column moved to another table, we'll return newTable.newCol (dotted)
    if (sc.specialColumnMoves && sc.specialColumnMoves[oldCol]) {
      const m = sc.specialColumnMoves[oldCol];
      return `${m.table}.${m.col}`;
    }
    // lowercase?
    if (sc.lowercaseIdentifiers) return oldCol.toLowerCase();
    return oldCol;
  }

  // Main walker
  walkAst(ast, (node) => {
    // 1) RangeVar (table references)
    if (node.RangeVar) {
      const old = extractRangeVarName(node);
      const newName = remapTableName(old);
      if (old && newName && old !== newName) {
        // update relname
        node.RangeVar.relname = newName;
        // optionally also update relpname if present
        if (node.RangeVar.relpname) node.RangeVar.relpname = newName;
      }
      // If lowercaseIdentifiers is set, lowercase relname
      if (sc.lowercaseIdentifiers && node.RangeVar.relname) {
        node.RangeVar.relname = node.RangeVar.relname.toLowerCase();
      }
    }

    // 2) ColumnRef nodes
    if (node.ColumnRef) {
      const current = extractColumnRefName({ ColumnRef: node.ColumnRef });
      if (current) {
        // qualified name parts
        const parts = current.split(".");
        // if first part is an alias or table name and specialColumnMoves maps only column (no qual),
        // handle by checking last part for column
        let last = parts[parts.length - 1];
        let remapped = remapColumnName(last);
        if (remapped && remapped.includes(".")) {
          // special move returned something like newTable.newCol
          const [newTable, newCol] = remapped.split(".");
          // replace parts to reflect new table qualification
          parts[0] = newTable; // naive — replace leftmost with newTable (best-effort)
          parts[parts.length - 1] = newCol;
        } else if (remapped) {
          parts[parts.length - 1] = remapped;
        }
        // if lowercaseIdentifiers -> lowercase each part
        if (sc.lowercaseIdentifiers) {
          for (let i = 0; i < parts.length; i++) parts[i] = parts[i].toLowerCase();
        }
        // update ColumnRef fields
        node.ColumnRef.fields = parts.map((p) => ({ String: { sval: p } }));
      }
    }

    // 3) A_Expr operator modification (ILIKE etc.)
    if (node.A_Expr && node.A_Expr.name && node.A_Expr.name[0] && node.A_Expr.name[0].String) {
      const opStr = node.A_Expr.name[0].String.sval ?? node.A_Expr.name[0].String.str;
      if (opStr && sc.operatorMap && sc.operatorMap[opStr]) {
        node.A_Expr.name[0].String.sval = sc.operatorMap[opStr];
      }
      if (sc.lowercaseIdentifiers && node.A_Expr.name[0].String.sval) {
        node.A_Expr.name[0].String.sval = node.A_Expr.name[0].String.sval.toLowerCase();
      }
    }

    // 4) ResTarget alias renames: sometimes a ResTarget has a "name" field
    if (node.ResTarget && node.ResTarget.name && typeof node.ResTarget.name === "string" && sc.columns) {
      const oldName = node.ResTarget.name;
      if (sc.columns[oldName]) {
        node.ResTarget.name = sc.columns[oldName];
      } else if (sc.lowercaseIdentifiers) {
        node.ResTarget.name = oldName.toLowerCase();
      }
    }

    // 5) CTE rename: WithClause -> list of CommonTableExpr nodes: change cte relation names
    if (node.CommonTableExpr && node.CommonTableExpr.ctename && sc.renameCTE && sc.renameCTE[node.CommonTableExpr.ctename]) {
      node.CommonTableExpr.ctename = sc.renameCTE[node.CommonTableExpr.ctename];
    }

    // 6) Parameter placeholders are left alone — but if lowercaseIdentifiers, we won't touch %(... )s since they are constants/params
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
      const ast = await parseQuery(sqlQueries[i]);
      originalAsts.push(ast);
    } catch (err: any) {
      console.error(`Failed to parse original query ${i}:`, err?.message ?? err);
      originalAsts.push(null);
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
        newSql = await deparse(astCopy);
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
        await parseQuery(newSql);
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

runAll().catch((e) => {
  console.error("Fatal error running migration tests:", e);
});

/**
 * -------------------  Mock NEW DB SCHEMA  -------------------
 *
 * Represents your latest migrated schema (after all 10 scenarios).
 * Each schema entry: { [tableName]: string[] of valid columns }
 */

const newSchema: Record<string, string[]> = {
  analytics_sessions: [
    "id", "input_cluster", "org_id", "repo", "created_ts", "session_cost", "trace", "labels"
  ],
  analytics_cluster_groups: [
    "cluster_id", "details", "org_id", "repo", "cluster_type"
  ],
  analytics_clusters: [
    "cluster_id", "details", "org_id", "repo", "cluster_type"
  ],
  analytics_clusters_v2: [
    "cluster_id", "details", "org_id", "repo", "cluster_type"
  ],
  analytics_topics: [
    "theme_id", "name", "details", "org_id", "repo", "is_active",
    "total_conversations", "total_clusters", "theme_type"
  ],
  analytics_assessments: [
    "id", "accountId", "repoId", "sessionId"
  ],
  analytics_reviewers: [
    "id", "evaluationId", "accountId", "repoId", "resultNumber"
  ],
  analytics_organization_evaluator_names: [
    "id", "organization_id", "evaluator_id", "name"
  ],
  analytics_params: [
    "org", "repo", "k"
  ],
  analytics_low_clarity_sessions: [
    "sessionId", "avg_clarity"
  ]
};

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

  walkAst(ast, (node) => {
    if (node.RangeVar) {
      const t = extractRangeVarName(node);
      if (t) {
        tablesUsed.add(t);
        if (!schema[t]) missingTables.add(t);
      }
    }

    if (node.ColumnRef) {
      const colName = extractColumnRefName({ ColumnRef: node.ColumnRef });
      if (colName) {
        columnsUsed.add(colName);
        const parts = colName.split(".");
        const table = parts.length > 1 ? parts[0] : null;
        const column = parts[parts.length - 1];
        if (table && schema[table]) {
          if (!schema[table].includes(column)) {
            missingColumns.add(`${table}.${column}`);
          }
        } else if (!table && !Object.values(schema).some(cols => cols.includes(column))) {
          missingColumns.add(column);
        }
      }
    }
  });

  return {
    tablesUsed: [...tablesUsed],
    columnsUsed: [...columnsUsed],
    missingTables: [...missingTables],
    missingColumns: [...missingColumns],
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
      originalAsts.push(await parseQuery(sqlQueries[i]));
    } catch (err: any) {
      console.error(`❌ Failed to parse Query ${i + 1}:`, err.message);
      originalAsts.push(null);
    }
  }

  // Iterate scenarios
  for (const sc of scenarios) {
    console.log(`\n\n===== Running ${sc.name} =====`);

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

      // Apply AST mutations
      applyScenario(astCopy, sc);

      // Deparse + verify syntax
      let validSQL = false;
      let reconstructedSQL = "";
      try {
        reconstructedSQL = await deparse(astCopy);
        await parseQuery(reconstructedSQL);
        validSQL = true;
      } catch (err) {
        validSQL = false;
      }

      // Perform semantic verification
      const semantics = verifySemantics(astCopy, newSchema);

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
