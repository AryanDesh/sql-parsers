import { Parser} from "node-sql-parser";

const main = async () => {  
const sql = `
WITH params AS (
    SELECT 1 AS org, 2 AS repo, 20 AS k
), unclear_q AS (
    SELECT ic.description AS question_type, COUNT(*) AS total,
           array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) as trace_ids
    FROM conversations c
    JOIN params p ON c.organization_id = p.org AND c.repo_id = p.repo
    JOIN clusters ic ON ic.cluster_id = c.input_cluster_id
                    AND ic.cluster_type = 'input'
                    AND ic.organization_id = c.organization_id
                    AND ic.repo_id = c.repo_id
    WHERE c.has_evaluations = true
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(c.evaluator_results) e
         WHERE e->>'evaluatorName' ILIKE '%%clarity%%'
           AND (e->>'resultNumber')::numeric < 0.5
      )
      AND c.created_at >= '2025-11-04T11:00:00'
      AND c.created_at <= '2025-11-05T19:00:00'
)
SELECT * FROM unclear_q;
`;

const parser = new Parser();

try {
  // Step 1: Parse SQL → AST
  const ast = parser.astify(sql, { database: 'postgresql' });
  console.log("✅ Parsed AST (truncated for readability):");
  console.log(JSON.stringify(ast, null, 2));

  // Step 2: Deparse AST → SQL
  const reconstructed = parser.sqlify(ast, { database: 'postgresql' });
  console.log("\n🔁 Reconstructed SQL:");
  console.log(reconstructed);

  // Step 3: Verify round-trip fidelity
  console.log(
    "\n🧩 Round-trip identical?",
    reconstructed.replace(/\s+/g, " ").trim() === sql.replace(/\s+/g, " ").trim()
  );
} catch (err) {
  console.error("❌ Error parsing or deparsing SQL:", err);
}
}

main();