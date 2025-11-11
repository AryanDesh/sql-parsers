import { parse, deparse } from 'pgsql-parser';

type ColumnDefinition = {
  name: string;
  type: string;
  nullable?: boolean;
  description?: string;
  references?: string;
};

interface TableDefinition {
  name: string;
  schema: string;
  description: string;
  columns: ColumnDefinition[];
  primaryKey?: string[];
  indexes?: string[];
  relations?: string[];
}

interface DatabaseDefinition {
  name: string;
  description: string;
  tables: TableDefinition[];
}

interface SqlSample {
  id: string;
  label: string;
  sql: string;
}

type RenameColumnChange = {
  type: 'renameColumn';
  from: string;
  to: string;
  targetAliases?: string[];
  description?: string;
};

type RenameTableChange = {
  type: 'renameTable';
  from: string;
  to: string;
  description?: string;
};

type RenameAliasChange = {
  type: 'renameAlias';
  from: string;
  to: string;
  description?: string;
};

type RenameStringLiteralChange = {
  type: 'renameStringLiteral';
  from: string;
  to: string;
  description?: string;
};

type RenameCteChange = {
  type: 'renameCte';
  from: string;
  to: string;
  description?: string;
};

type MigrationChange =
  | RenameColumnChange
  | RenameTableChange
  | RenameAliasChange
  | RenameStringLiteralChange
  | RenameCteChange;

interface MigrationScenario {
  id: string;
  name: string;
  summary: string;
  schemaNotes: string[];
  changes: MigrationChange[];
}

interface AppliedChangeRecord {
  change: MigrationChange;
  changed: boolean;
}

const MOCK_DATABASE: DatabaseDefinition = {
  name: 'analytics_platform',
  description:
    'Mock analytics warehouse capturing conversational telemetry, clustering, theme metrics, and evaluator feedback.',
  tables: [
    {
      name: 'conversations',
      schema: 'public',
      description:
        'Captures individual conversational exchanges, derived metrics, cluster/theme relationships, and evaluation metadata.',
      primaryKey: ['conversation_id'],
      columns: [
        { name: 'conversation_id', type: 'bigint', nullable: false, description: 'Primary surrogate key.' },
        { name: 'session_id', type: 'text', description: 'Legacy session identifier tied to user journeys.' },
        { name: 'session_uuid', type: 'uuid', description: 'New UUID-based session identifier.' },
        { name: 'trace_id', type: 'text', description: 'Unique trace identifier for telemetry correlation.' },
        { name: 'trace_uuid', type: 'uuid', description: 'Future-proofed trace identifier using UUID.' },
        { name: 'input_cluster_id', type: 'uuid', description: 'Link to the input cluster assigned to the conversation.' },
        { name: 'cluster_input_id', type: 'uuid', description: 'Alternate identifier for renamed input cluster relationship.' },
        { name: 'input_theme_id', type: 'uuid', description: 'Optional link to high level input theme.' },
        { name: 'organization_id', type: 'text', nullable: false, description: 'Tenant organization identifier.' },
        { name: 'repo_id', type: 'text', nullable: false, description: 'Repository identifier within an organization.' },
        { name: 'created_at', type: 'timestamptz', nullable: false, description: 'Conversation creation timestamp.' },
        { name: 'latency', type: 'numeric', description: 'Average latency in milliseconds.' },
        { name: 'total_cost', type: 'numeric', description: 'Cost of conversation execution in USD.' },
        { name: 'tags', type: 'jsonb', description: 'Key/value tags applied for experimentation and segmentation.' },
        { name: 'substep_names', type: 'jsonb', description: 'Ordered list of sub-steps executed for the conversation.' },
        { name: 'substeps', type: 'jsonb', description: 'Renamed json structure for substep metadata.' },
        { name: 'has_evaluations', type: 'boolean', description: 'Indicates whether evaluation data exists for the conversation.' },
        { name: 'evaluator_results', type: 'jsonb', description: 'Evaluator responses capturing scores and comments.' },
        { name: 'input', type: 'text', description: 'Original user input captured for aggregation.' }
      ],
      indexes: [
        'idx_conversations_org_repo_created_at',
        'idx_conversations_session_id',
        'idx_conversations_input_cluster_id',
        'idx_conversations_tags_gin'
      ],
      relations: [
        'input_cluster_id → clusters.cluster_id',
        'input_theme_id → themes.theme_id',
        'organization_id, repo_id → organizations_repos (composite foreign key)'
      ]
    },
    {
      name: 'clusters',
      schema: 'public',
      description:
        'Stores clustered representations of inputs for discovery and aggregation scenarios.',
      primaryKey: ['cluster_id'],
      columns: [
        { name: 'cluster_id', type: 'uuid', nullable: false, description: 'Primary identifier for the cluster.' },
        { name: 'organization_id', type: 'text', nullable: false },
        { name: 'repo_id', type: 'text', nullable: false },
        { name: 'description', type: 'text', description: 'Human readable descriptor for the cluster.' },
        { name: 'label', type: 'text', description: 'Renamed descriptor column used after taxonomy refresh.' },
        { name: 'cluster_type', type: 'text', description: 'Legacy cluster type enumeration.' },
        { name: 'cluster_kind', type: 'text', description: 'New cluster type enumeration replacing cluster_type.' }
      ],
      indexes: ['idx_clusters_org_repo', 'idx_clusters_type'],
      relations: [
        'organization_id, repo_id → organizations_repos (composite foreign key)',
        'cluster_id ← conversations.input_cluster_id'
      ]
    },
    {
      name: 'evaluations',
      schema: 'public',
      description: 'Evaluation sessions capturing scores for conversations.',
      primaryKey: ['id'],
      columns: [
        { name: 'id', type: 'uuid', nullable: false },
        { name: 'accountId', type: 'text', nullable: false },
        { name: 'repoId', type: 'text', nullable: false },
        { name: 'sessionId', type: 'text', description: 'Legacy session identifier tied to evaluation session.' },
        { name: 'sessionUuid', type: 'uuid', description: 'New UUID key for evaluation session.' },
        { name: 'traceId', type: 'text', description: 'Trace associated with the evaluation event.' },
        { name: 'created_at', type: 'timestamptz', description: 'Timestamp of evaluation.' }
      ],
      relations: ['accountId, repoId → accounts_repos (composite foreign key)']
    },
    {
      name: 'evaluators',
      schema: 'public',
      description: 'Stores evaluator outputs referencing evaluation sessions.',
      primaryKey: ['id'],
      columns: [
        { name: 'id', type: 'uuid', nullable: false },
        { name: 'evaluationId', type: 'uuid', nullable: false },
        { name: 'accountId', type: 'text', nullable: false },
        { name: 'repoId', type: 'text', nullable: false },
        { name: 'resultNumber', type: 'numeric', description: 'Legacy numeric score output.' },
        { name: 'score_value', type: 'numeric', description: 'New evaluator score field replacing resultNumber.' }
      ],
      relations: ['evaluationId → evaluations.id']
    },
    {
      name: 'organization_evaluator_names',
      schema: 'public',
      description: 'Maps evaluator ids to human readable names scoped to organization.',
      primaryKey: ['id'],
      columns: [
        { name: 'id', type: 'uuid', nullable: false },
        { name: 'evaluator_id', type: 'uuid', nullable: false },
        { name: 'organization_id', type: 'text', nullable: false },
        { name: 'name', type: 'text', description: 'Canonical name of evaluator for filtering.' }
      ],
      relations: ['evaluator_id → evaluators.id']
    },
    {
      name: 'themes',
      schema: 'public',
      description: 'Aggregated clusters grouped into broader human curated themes.',
      primaryKey: ['theme_id'],
      columns: [
        { name: 'theme_id', type: 'uuid', nullable: false },
        { name: 'organization_id', type: 'text', nullable: false },
        { name: 'repo_id', type: 'text', nullable: false },
        { name: 'theme_type', type: 'text', description: 'Legacy theme classification.' },
        { name: 'type', type: 'text', description: 'Renamed theme classification column.' },
        { name: 'name', type: 'text', description: 'Human friendly theme name.' },
        { name: 'description', type: 'text' },
        { name: 'total_conversations', type: 'integer', description: 'Legacy conversation aggregate metric.' },
        { name: 'conversation_total', type: 'integer', description: 'New conversation aggregate metric.' },
        { name: 'total_clusters', type: 'integer', description: 'Legacy cluster aggregate metric.' },
        { name: 'cluster_total', type: 'integer', description: 'New cluster aggregate metric.' },
        { name: 'is_active', type: 'boolean', description: 'Indicates whether the theme is active for reporting.' }
      ],
      indexes: ['idx_themes_org_repo_type'],
      relations: ['theme_id ← conversations.input_theme_id']
    }
  ]
};

const SQL_SAMPLES: SqlSample[] = [
  {
    id: 'Q1',
    label: 'Session trace counts for handcrafted luxury clusters',
    sql: `SELECT c.session_id, COUNT(*) AS trace_count, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
WHERE c.organization_id = '1'
  AND c.repo_id = '2'
  AND ic.description ILIKE '%%handcrafted luxury items%%'
GROUP BY c.session_id
ORDER BY trace_count DESC;`
  },
  {
    id: 'Q2',
    label: 'Duplicate session trace query for regression tracking',
    sql: `SELECT c.session_id, COUNT(*) AS trace_count, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
WHERE c.organization_id = '1'
  AND c.repo_id = '2'
  AND ic.description ILIKE '%%handcrafted luxury items%%'
GROUP BY c.session_id
ORDER BY trace_count DESC;`
  },
  {
    id: 'Q3',
    label: 'Cluster query counts parameterized via CTE',
    sql: `WITH params AS (
  SELECT '1' AS org, '2' AS repo
)
SELECT ic.description, COUNT(*) AS query_count, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
  AND c.organization_id = ic.organization_id
  AND c.repo_id = ic.repo_id
WHERE c.organization_id = (SELECT org FROM params)
  AND c.repo_id = (SELECT repo FROM params)
  AND ic.cluster_type = 'input'
GROUP BY ic.description
ORDER BY query_count DESC;`
  },
  {
    id: 'Q4',
    label: 'Cluster query counts with inline cluster type predicate',
    sql: `WITH params AS (
  SELECT '1' AS org, '2' AS repo
)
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
ORDER BY query_count DESC;`
  },
  {
    id: 'Q5',
    label: 'Cluster latency aggregation windowed by time',
    sql: `SELECT ic.description, COUNT(*) AS conversation_count, AVG(c.latency) AS avg_latency, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM conversations c
JOIN clusters ic 
  ON c.input_cluster_id = ic.cluster_id 
  AND ic.cluster_type = 'input' 
  AND c.organization_id = ic.organization_id 
  AND c.repo_id = ic.repo_id 
WHERE c.organization_id = '1' 
  AND c.repo_id = '2' 
  AND c.created_at >= '2025-11-04T11:00:00' 
  AND c.created_at <= '2025-11-05T19:00:00' 
GROUP BY ic.description 
ORDER BY conversation_count DESC;`
  },
  {
    id: 'Q6',
    label: 'Cluster retrieval sub-step detection within interval',
    sql: `SELECT ic.description, COUNT(*) AS count, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
  AND ic.cluster_type = 'input'
  AND c.organization_id = ic.organization_id
  AND c.repo_id = ic.repo_id
WHERE c.organization_id = '1'
  AND c.repo_id = '2'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(c.substep_names) s
    WHERE s->>'substepType' = 'retrieval'
  )
  AND c.created_at >= '2025-11-04T11:00:00' 
  AND c.created_at <= '2025-11-05T19:00:00'
GROUP BY ic.description
ORDER BY count DESC;`
  },
  {
    id: 'Q7',
    label: 'Session cost aggregation scoped by tags',
    sql: `SELECT ic.description AS session_type, COUNT(DISTINCT c.session_id) AS session_count, AVG(c.total_cost) AS avg_session_cost, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
  AND ic.cluster_type = 'input'
WHERE c.organization_id = '1'
  AND c.repo_id = '2'
  AND c.tags @> '{"pb": 82}'
  AND c.created_at >= '2025-11-04T11:00:00' 
  AND c.created_at <= '2025-11-05T19:00:00'
GROUP BY ic.description
ORDER BY session_count DESC;`
  },
  {
    id: 'Q8',
    label: 'Session counts scoped by tags without cost metric',
    sql: `SELECT ic.description AS session_type, COUNT(DISTINCT c.session_id) AS session_count, array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM conversations c
JOIN clusters ic ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
  AND ic.cluster_type = 'input'
WHERE c.organization_id = '1'
  AND c.repo_id = '2'
  AND c.tags @> '{"pb": 82}'
  AND c.created_at >= '2025-11-04T11:00:00' 
  AND c.created_at <= '2025-11-05T19:00:00'
GROUP BY ic.description
ORDER BY session_count DESC;`
  },
  {
    id: 'Q9',
    label: 'Low clarity session detection joined with clusters',
    sql: `WITH low_clarity_sessions AS (
  SELECT ev."sessionId", AVG(evals."resultNumber") AS avg_clarity
  FROM evaluations ev
  JOIN evaluators evals 
    ON evals."evaluationId" = ev.id
    AND evals."accountId" = ev."accountId"
    AND evals."repoId" = ev."repoId"
  JOIN organization_evaluator_names oen 
    ON oen.evaluator_id = evals.id
    AND oen.organization_id = '1'
  WHERE ev."accountId" = '1'
    AND ev."repoId" = '2'
    AND oen.name ILIKE '%%clarity%%'
  GROUP BY ev."sessionId"
  HAVING AVG(evals."resultNumber") < 0.5
)
SELECT 
  ic.description AS session_type,
  COUNT(DISTINCT c.session_id) AS session_count,
  AVG(lcs.avg_clarity) AS avg_clarity_score,
  array_agg(DISTINCT c.session_id) FILTER (WHERE c.session_id IS NOT NULL) AS session_ids
FROM low_clarity_sessions lcs
JOIN conversations c 
  ON c.session_id = lcs."sessionId"
  AND c.organization_id = '1'
  AND c.repo_id = '2'
  AND c.created_at >= '2025-11-04T11:00:00' 
  AND c.created_at <= '2025-11-05T19:00:00'
JOIN clusters ic 
  ON c.input_cluster_id = ic.cluster_id
  AND ic.organization_id = c.organization_id
  AND ic.repo_id = c.repo_id
  AND ic.cluster_type = 'input'
GROUP BY ic.description
ORDER BY session_count DESC;`
  },
  {
    id: 'Q10',
    label: 'Theme leaderboard with optional conversation window',
    sql: `WITH params AS (
  SELECT '1' AS org, '2' AS repo, 20 AS k
)
SELECT t.name, t.description, t.total_conversations, t.total_clusters, array_agg(DISTINCT c.trace_id) FILTER (WHERE c.trace_id IS NOT NULL) AS trace_ids
FROM themes t
LEFT JOIN conversations c 
  ON c.input_theme_id = t.theme_id 
  AND c.organization_id = t.organization_id 
  AND c.repo_id = t.repo_id
WHERE t.organization_id = (SELECT org FROM params)
  AND t.repo_id = (SELECT repo FROM params)
  AND t.theme_type = 'input'
  AND t.is_active = true
  AND (
    c.created_at IS NULL 
    OR (
      c.created_at >= '2025-11-04T11:00:00' 
      AND c.created_at <= '2025-11-05T19:00:00'
    )
  )
GROUP BY t.theme_id, t.name, t.description, t.total_conversations, t.total_clusters
ORDER BY t.total_conversations DESC
LIMIT 20;`
  }
];

const MIGRATION_SCENARIOS: MigrationScenario[] = [
  {
    id: 'S1',
    name: 'Session identifiers upgraded to UUIDs',
    summary:
      'All session primary keys migrate from legacy text-based identifiers to canonical UUID equivalents across conversations and evaluation artifacts.',
    schemaNotes: [
      'Rename conversations.session_id → conversations.session_uuid to reflect UUID rollout.',
      'Rename evaluations."sessionId" → evaluations."sessionUuid" to maintain referential integrity.',
      'Expose session_uuid_list alias to reflect new projection naming conventions.'
    ],
    changes: [
      { type: 'renameColumn', from: 'session_id', to: 'session_uuid', targetAliases: ['c'] },
      { type: 'renameColumn', from: 'sessionId', to: 'sessionUuid', targetAliases: ['ev', 'lcs'] },
      { type: 'renameAlias', from: 'session_ids', to: 'session_uuid_list' }
    ]
  },
  {
    id: 'S2',
    name: 'Conversations table renamed to conversation_events',
    summary:
      'Operational data store rename to better align with upstream ingestion pipeline, keeping aliases intact.',
    schemaNotes: [
      'Rename table conversations → conversation_events.',
      'All downstream joins continue using short aliases, but table references must be updated.'
    ],
    changes: [{ type: 'renameTable', from: 'conversations', to: 'conversation_events' }]
  },
  {
    id: 'S3',
    name: 'Trace identifiers migrated to UUIDs',
    summary:
      'Trace identifiers across fact tables now use UUID columns to unify tracing strategies across services.',
    schemaNotes: [
      'Rename conversations.trace_id → conversations.trace_uuid.',
      'Derived projections now expose trace_uuid_list naming convention.'
    ],
    changes: [
      { type: 'renameColumn', from: 'trace_id', to: 'trace_uuid', targetAliases: ['c'] },
      { type: 'renameAlias', from: 'trace_ids', to: 'trace_uuid_list' }
    ]
  },
  {
    id: 'S4',
    name: 'Cluster descriptor taxonomy refresh',
    summary:
      'Cluster descriptions are now called labels following taxonomy enrichment efforts.',
    schemaNotes: [
      'Rename clusters.description → clusters.label while keeping legacy column for backfills.',
      'Groupings and projections should reference label moving forward.'
    ],
    changes: [{ type: 'renameColumn', from: 'description', to: 'label', targetAliases: ['ic'] }]
  },
  {
    id: 'S5',
    name: 'Cluster type enumeration broadened',
    summary:
      'Cluster type column renamed to cluster_kind and enum literal updated to clarify ingestion semantics.',
    schemaNotes: [
      'Rename clusters.cluster_type → clusters.cluster_kind.',
      "Literal 'input' replaced by 'input_cluster' to disambiguate from theme types."
    ],
    changes: [
      { type: 'renameColumn', from: 'cluster_type', to: 'cluster_kind', targetAliases: ['ic'] },
      { type: 'renameStringLiteral', from: 'input', to: 'input_cluster' }
    ]
  },
  {
    id: 'S6',
    name: 'Retrieval substep metadata normalized',
    summary:
      'JSON payload for sub-steps adopts new naming for retrieval-related keys and values.',
    schemaNotes: [
      "JSON key 'substepType' renamed to 'step_kind'.",
      "JSON value 'retrieval' renamed to 'document_retrieval'."
    ],
    changes: [
      { type: 'renameStringLiteral', from: 'substepType', to: 'step_kind' },
      { type: 'renameStringLiteral', from: 'retrieval', to: 'document_retrieval' }
    ]
  },
  {
    id: 'S7',
    name: 'Evaluator scoring fields renamed',
    summary:
      'Evaluator outputs now expose score_value instead of resultNumber to harmonize analytics naming.',
    schemaNotes: [
      'Rename evaluators.resultNumber → evaluators.score_value.',
      "JSON evaluator payload key 'resultNumber' renamed to 'score_value'."
    ],
    changes: [
      { type: 'renameColumn', from: 'resultNumber', to: 'score_value', targetAliases: ['evals'] },
      { type: 'renameStringLiteral', from: 'resultNumber', to: 'score_value' }
    ]
  },
  {
    id: 'S8',
    name: 'Theme conversation aggregate renamed',
    summary:
      'Conversation totals renamed to conversation_total for clarity in dashboards.',
    schemaNotes: [
      'Rename themes.total_conversations → themes.conversation_total.',
      'Ordering clauses must use the new conversation_total column.'
    ],
    changes: [{ type: 'renameColumn', from: 'total_conversations', to: 'conversation_total', targetAliases: ['t'] }]
  },
  {
    id: 'S9',
    name: 'Theme cluster aggregate renamed',
    summary:
      'Cluster totals renamed to cluster_total to align naming across aggregates.',
    schemaNotes: [
      'Rename themes.total_clusters → themes.cluster_total.',
      'Group by clauses incorporate new cluster_total column.'
    ],
    changes: [{ type: 'renameColumn', from: 'total_clusters', to: 'cluster_total', targetAliases: ['t'] }]
  },
  {
    id: 'S10',
    name: 'Low clarity session CTE broadened to low signal sessions',
    summary:
      'Low clarity detection now tracks broader low signal sessions requiring renamed CTE and metrics.',
    schemaNotes: [
      'Rename CTE low_clarity_sessions → low_signal_sessions.',
      'Rename derived column avg_clarity → avg_signal.',
      'Expose avg_signal_score alias in outer query.'
    ],
    changes: [
      { type: 'renameCte', from: 'low_clarity_sessions', to: 'low_signal_sessions' },
      { type: 'renameAlias', from: 'avg_clarity', to: 'avg_signal' },
      { type: 'renameColumn', from: 'avg_clarity', to: 'avg_signal', targetAliases: ['lcs'] },
      { type: 'renameAlias', from: 'avg_clarity_score', to: 'avg_signal_score' }
    ]
  }
];

type VisitorContext = { parent: any; key: string | number | null };
type AstVisitor = (node: any, context: VisitorContext) => void;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function traverseAst(root: any, visitor: AstVisitor): void {
  const stack: Array<{ node: any; context: VisitorContext }> = [
    { node: root, context: { parent: null, key: null } }
  ];

  while (stack.length > 0) {
    const { node, context } = stack.pop()!;
    if (node === null || typeof node !== 'object') {
      continue;
    }

    visitor(node, context);

    if (Array.isArray(node)) {
      for (let index = node.length - 1; index >= 0; index -= 1) {
        stack.push({ node: node[index], context: { parent: node, key: index } });
      }
    } else {
      const entries = Object.entries(node);
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const [key, value] = entries[i];
        stack.push({ node: value, context: { parent: node, key } });
      }
    }
  }
}

function isStringNode(value: any): value is { String: { sval: string } } {
  return Boolean(value && value.String && typeof value.String.sval === 'string');
}

function getQualifier(fields: any[]): string | null {
  if (fields.length < 2) {
    return null;
  }
  const qualifierCandidate = fields[fields.length - 2];
  if (isStringNode(qualifierCandidate)) {
    return qualifierCandidate.String.sval;
  }
  return null;
}

function applyRenameColumn(ast: any, change: RenameColumnChange): boolean {
  let mutated = false;

  traverseAst(ast, (node) => {
    if (node && node.ColumnRef && Array.isArray(node.ColumnRef.fields)) {
      const fields = node.ColumnRef.fields;
      if (fields.length === 0) {
        return;
      }
      const last = fields[fields.length - 1];
      if (!isStringNode(last)) {
        return;
      }

      if (last.String.sval !== change.from) {
        return;
      }

      if (change.targetAliases && change.targetAliases.length > 0) {
        const qualifier = getQualifier(fields);
        if (!qualifier || !change.targetAliases.includes(qualifier)) {
          return;
        }
      }

      last.String.sval = change.to;
      mutated = true;
    }
  });

  return mutated;
}

function applyRenameTable(ast: any, change: RenameTableChange): boolean {
  let mutated = false;

  traverseAst(ast, (node) => {
    if (node && node.RangeVar && node.RangeVar.relname === change.from) {
      node.RangeVar.relname = change.to;
      mutated = true;
    }
  });

  return mutated;
}

function applyRenameAlias(ast: any, change: RenameAliasChange): boolean {
  let mutated = false;

  traverseAst(ast, (node) => {
    if (node && node.ResTarget && node.ResTarget.name === change.from) {
      node.ResTarget.name = change.to;
      mutated = true;
    }

    if (node && node.ColumnRef && Array.isArray(node.ColumnRef.fields)) {
      const fields = node.ColumnRef.fields;
      if (fields.length === 1) {
        const field = fields[0];
        if (isStringNode(field) && field.String.sval === change.from) {
          field.String.sval = change.to;
          mutated = true;
        }
      }
    }

    if (node && node.Alias && node.Alias.aliasname === change.from) {
      node.Alias.aliasname = change.to;
      mutated = true;
    }
  });

  return mutated;
}

function applyRenameStringLiteral(ast: any, change: RenameStringLiteralChange): boolean {
  let mutated = false;

  traverseAst(ast, (node) => {
    if (node && node.A_Const && node.A_Const.sval && node.A_Const.sval.sval === change.from) {
      node.A_Const.sval.sval = change.to;
      mutated = true;
    }
  });

  return mutated;
}

function applyRenameCte(ast: any, change: RenameCteChange): boolean {
  let mutated = false;

  traverseAst(ast, (node) => {
    if (node && node.CommonTableExpr && node.CommonTableExpr.ctename === change.from) {
      node.CommonTableExpr.ctename = change.to;
      mutated = true;
    }

    if (node && node.RangeVar && node.RangeVar.relname === change.from) {
      node.RangeVar.relname = change.to;
      mutated = true;
    }
  });

  return mutated;
}

function applyChange(ast: any, change: MigrationChange): boolean {
  switch (change.type) {
    case 'renameColumn':
      return applyRenameColumn(ast, change);
    case 'renameTable':
      return applyRenameTable(ast, change);
    case 'renameAlias':
      return applyRenameAlias(ast, change);
    case 'renameStringLiteral':
      return applyRenameStringLiteral(ast, change);
    case 'renameCte':
      return applyRenameCte(ast, change);
  }

  const exhaustiveCheck: never = change;
  throw new Error(`Unsupported migration change type: ${(exhaustiveCheck as any).type}`);
}

function applyScenario(ast: any, scenario: MigrationScenario): { mutatedAst: any; records: AppliedChangeRecord[] } {
  const cloned = deepClone(ast);
  const records = scenario.changes.map((change) => ({
    change,
    changed: applyChange(cloned, change)
  }));

  return { mutatedAst: cloned, records };
}

function describeChange(change: MigrationChange): string {
  switch (change.type) {
    case 'renameColumn':
      return `renameColumn ${change.from} → ${change.to}${change.targetAliases ? ` [aliases: ${change.targetAliases.join(', ')}]` : ''}`;
    case 'renameTable':
      return `renameTable ${change.from} → ${change.to}`;
    case 'renameAlias':
      return `renameAlias ${change.from} → ${change.to}`;
    case 'renameStringLiteral':
      return `renameStringLiteral '${change.from}' → '${change.to}'`;
    case 'renameCte':
      return `renameCte ${change.from} → ${change.to}`;
  }

  const exhaustiveCheck: never = change;
  return (exhaustiveCheck as { type: string }).type;
}

function formatChangeRecords(records: AppliedChangeRecord[]): string {
  if (records.length === 0) {
    return 'None';
  }
  return records
    .map((record) => `${describeChange(record.change)} [${record.changed ? 'applied' : 'skipped'}]`)
    .join('; ');
}

function indentMultiline(text: string, indent: string): string {
  return text
    .split('\n')
    .map((line) => indent + line)
    .join('\n');
}

function logDatabaseSummary(definition: DatabaseDefinition): void {
  console.log('🗄️  Mock Database Definition');
  console.log(`Database: ${definition.name}`);
  console.log(definition.description);
  console.log('Tables:');
  definition.tables.forEach((table) => {
    console.log(`  • ${table.schema}.${table.name} — ${table.description}`);
    table.columns.forEach((column) => {
      const nullable = column.nullable === false ? 'NOT NULL' : 'NULLABLE';
      const notes = [nullable];
      if (column.description) {
        notes.push(column.description);
      }
      if (column.references) {
        notes.push(`FK ${column.references}`);
      }
      console.log(`      - ${column.name} (${column.type}) ${notes.join(' | ')}`);
    });
    if (table.primaryKey && table.primaryKey.length > 0) {
      console.log(`      PK: ${table.primaryKey.join(', ')}`);
    }
    if (table.indexes && table.indexes.length > 0) {
      console.log(`      Indexes: ${table.indexes.join(', ')}`);
    }
    if (table.relations && table.relations.length > 0) {
      console.log(`      Relations: ${table.relations.join('; ')}`);
    }
  });
}

async function main(): Promise<void> {
  console.log('============================================================');
  logDatabaseSummary(MOCK_DATABASE);

  console.log('\n🧾 Parsing baseline SQL samples...');
  const parsedSamples = [] as Array<{ sample: SqlSample; ast: any }>;
  for (const sample of SQL_SAMPLES) {
    const ast = await parse(sample.sql);
    parsedSamples.push({ sample, ast });
    console.log(`  • Parsed ${sample.id}: ${sample.label}`);
  }

  const scenarioOutcomes: Array<{
    scenario: MigrationScenario;
    results: Array<{
      sample: SqlSample;
      changed: boolean;
      valid: boolean;
      sql: string;
      changes: AppliedChangeRecord[];
      error?: unknown;
    }>;
  }> = [];

  for (const scenario of MIGRATION_SCENARIOS) {
    console.log('\n============================================================');
    console.log(`Scenario ${scenario.id}: ${scenario.name}`);
    console.log(scenario.summary);
    scenario.schemaNotes.forEach((note) => console.log(`  - ${note}`));

    const scenarioResults: Array<{
      sample: SqlSample;
      changed: boolean;
      valid: boolean;
      sql: string;
      changes: AppliedChangeRecord[];
      error?: unknown;
    }> = [];

    for (const { sample, ast } of parsedSamples) {
      const { mutatedAst, records } = applyScenario(ast, scenario);

      let sql = '';
      let valid = false;
      let error: unknown = null;

      try {
        sql = await deparse(mutatedAst);
        await parse(sql);
        valid = true;
      } catch (err) {
        error = err;
      }

      const changed = records.some((record) => record.changed);

      console.log(`\n  Query ${sample.id} — ${sample.label}`);
      console.log(`    Changes: ${formatChangeRecords(records)}`);
      console.log(`    AST mutated: ${changed ? 'Yes' : 'No'}`);
      console.log(`    Validation: ${valid ? '✅ valid' : '❌ invalid'}`);
      if (!valid && error) {
        console.log(`    Error: ${(error as Error).message}`);
      }
      if (sql) {
        console.log(indentMultiline(sql, '    '));
      }

      scenarioResults.push({ sample, changed, valid, sql, changes: records, error });
    }

    scenarioOutcomes.push({ scenario, results: scenarioResults });
  }

  console.log('\n============================================================');
  console.log('📊 Migration Summary');
  scenarioOutcomes.forEach(({ scenario, results }) => {
    const modifiedCount = results.filter((result) => result.changed).length;
    const successCount = results.filter((result) => result.valid).length;
    console.log(`Scenario ${scenario.id} (${scenario.name}) → Modified ${modifiedCount}/${results.length} queries, ${successCount}/${results.length} re-validated successfully.`);
  });
}

main().catch((error) => {
  console.error('❌ Unexpected failure during migration workflow.');
  console.error(error);
  process.exit(1);
});
