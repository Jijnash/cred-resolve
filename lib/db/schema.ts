import {
  pgSchema,
  serial,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";

export const appSchema = pgSchema("app");
export const sandboxSchema = pgSchema("sandbox");

// ==================== APP SCHEMA ====================

export const users = appSchema.table("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(), // 'requester' | 'engineer' | 'pm' | 'admin'
  department: text("department").notNull(),
});

export const requests = appSchema.table("requests", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  requesterId: text("requester_id")
    .notNull()
    .references(() => users.id),
  status: text("status").notNull().default("new"),
  classification: text("classification"), // 'bug' | 'feature' | 'enhancement' | 'config_ops' | 'duplicate'
  confidence: doublePrecision("confidence").default(0),
  readiness: doublePrecision("readiness").default(0),
  missingFacts: jsonb("missing_facts").$type<string[]>().default([]),
  summary: text("summary").default(""),
  duplicateOf: text("duplicate_of"),
  recurring: boolean("recurring").default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const messages = appSchema.table("messages", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  authorType: text("author_type").notNull(), // 'user' | 'agent' | 'system'
  authorId: text("author_id"),
  content: text("content").notNull(),
  questions: jsonb("questions").$type<string[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const facts = appSchema.table("facts", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: text("value").notNull(),
  source: text("source").notNull(), // 'user' | 'evidence' | 'knowledge'
  confidence: doublePrecision("confidence").default(1),
  supersededBy: text("superseded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const classificationHistory = appSchema.table("classification_history", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  confidence: doublePrecision("confidence").notNull(),
  reasoning: text("reasoning").notNull(),
  evidenceIds: jsonb("evidence_ids").$type<string[]>().default([]),
  trigger: text("trigger").notNull(),
  actor: text("actor").notNull(), // 'agent' | user_id
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const agentRuns = appSchema.table("agent_runs", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  trigger: text("trigger").notNull(), // 'message' | 'followup' | 'eval'
  status: text("status").notNull().default("running"), // 'running' | 'done' | 'failed' | 'budget_exceeded'
  steps: integer("steps").default(0).notNull(),
  tokensIn: integer("tokens_in").default(0).notNull(),
  tokensOut: integer("tokens_out").default(0).notNull(),
  costUsd: doublePrecision("cost_usd").default(0).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  error: text("error"),
});

export const auditLog = appSchema.table("audit_log", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  runId: text("run_id"),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  tool: text("tool"),
  input: jsonb("input"),
  output: jsonb("output"),
  ok: boolean("ok").default(true).notNull(),
  error: text("error"),
  latencyMs: integer("latency_ms").default(0),
  tokensIn: integer("tokens_in").default(0),
  tokensOut: integer("tokens_out").default(0),
  costUsd: doublePrecision("cost_usd").default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const evidence = appSchema.table("evidence", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // 'log' | 'db' | 'api' | 'source' | 'config'
  summary: text("summary").notNull(),
  rawRef: jsonb("raw_ref"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const hypotheses = appSchema.table("hypotheses", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  statement: text("statement").notNull(),
  evidenceIds: jsonb("evidence_ids").$type<string[]>().default([]),
  confidence: doublePrecision("confidence").default(0.5),
  status: text("status").notNull().default("open"), // 'open' | 'confirmed' | 'rejected'
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const patches = appSchema.table("patches", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  hypothesisId: text("hypothesis_id"),
  attemptNo: integer("attempt_no").notNull().default(1),
  path: text("path").notNull(),
  oldContent: text("old_content").notNull(),
  newContent: text("new_content").notNull(),
  diff: text("diff").notNull(),
  rationale: text("rationale").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const testRuns = appSchema.table("test_runs", {
  id: text("id").primaryKey(),
  patchId: text("patch_id")
    .notNull()
    .references(() => patches.id, { onDelete: "cascade" }),
  passed: integer("passed").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  results: jsonb("results").$type<Array<{ name: string; ok: boolean; error?: string }>>().default([]),
  durationMs: integer("duration_ms").default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pullRequests = appSchema.table("pull_requests", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  patchId: text("patch_id")
    .notNull()
    .references(() => patches.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull().default("open"), // 'open' | 'merged' | 'rejected'
  reviewerId: text("reviewer_id"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const escalations = appSchema.table("escalations", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  packet: jsonb("packet").notNull(),
  ownerRole: text("owner_role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const prds = appSchema.table("prds", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  status: text("status").notNull().default("draft"), // 'draft' | 'awaiting_approval' | 'approved' | 'rejected'
  currentVersion: integer("current_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const prdVersions = appSchema.table("prd_versions", {
  id: text("id").primaryKey(),
  prdId: text("prd_id")
    .notNull()
    .references(() => prds.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  sections: jsonb("sections").$type<Record<string, unknown>>().notNull(),
  changeNote: text("change_note").default(""),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const requirements = appSchema.table("requirements", {
  id: text("id").primaryKey(),
  prdId: text("prd_id")
    .notNull()
    .references(() => prds.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  status: text("status").notNull().default("proposed"), // 'proposed' | 'agreed' | 'superseded' | 'conflicted'
  rationale: text("rationale").default(""),
  supersededBy: text("superseded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const conflicts = appSchema.table("conflicts", {
  id: text("id").primaryKey(),
  prdId: text("prd_id")
    .notNull()
    .references(() => prds.id, { onDelete: "cascade" }),
  requirementAId: text("requirement_a_id").notNull(),
  requirementBId: text("requirement_b_id").notNull(),
  explanation: text("explanation").notNull(),
  questionForDecider: text("question_for_decider").default(""),
  status: text("status").notNull().default("open"), // 'open' | 'resolved'
  decisionId: text("decision_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const decisions = appSchema.table("decisions", {
  id: text("id").primaryKey(),
  prdId: text("prd_id")
    .notNull()
    .references(() => prds.id, { onDelete: "cascade" }),
  conflictId: text("conflict_id"),
  text: text("text").notNull(),
  decidedBy: text("decided_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const approvals = appSchema.table("approvals", {
  id: text("id").primaryKey(),
  requestId: text("request_id").references(() => requests.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // 'prd' | 'pr' | 'config_change'
  refId: text("ref_id").notNull(),
  requestedRole: text("requested_role").notNull(),
  status: text("status").notNull().default("pending"), // 'pending' | 'approved' | 'rejected'
  decidedBy: text("decided_by"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

export const tickets = appSchema.table("tickets", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  prdVersionId: text("prd_version_id"),
  title: text("title").notNull(),
  description: text("description").notNull(),
  acceptanceCriteria: text("acceptance_criteria").default(""),
  status: text("status").notNull().default("todo"), // 'todo' | 'in_progress' | 'blocked' | 'done'
  assigneeId: text("assignee_id"),
  blockedBy: text("blocked_by"),
  blockerReason: text("blocker_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const ticketEvents = appSchema.table("ticket_events", {
  id: text("id").primaryKey(),
  ticketId: text("ticket_id")
    .notNull()
    .references(() => tickets.id, { onDelete: "cascade" }),
  fromStatus: text("from_status").notNull(),
  toStatus: text("to_status").notNull(),
  actor: text("actor").notNull(),
  note: text("note").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const followUps = appSchema.table("follow_ups", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  targetUserId: text("target_user_id").notNull(),
  message: text("message").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("pending"), // 'pending' | 'sent' | 'done'
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const knowledgeItems = appSchema.table("knowledge_items", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(), // 'resolved_bug' | 'product_doc' | 'prd' | 'business_rule' | 'feedback'
  title: text("title").notNull(),
  body: text("body").notNull(),
  source: text("source").notNull(),
  validFrom: timestamp("valid_from", { withTimezone: true }).defaultNow().notNull(),
  supersededBy: text("superseded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const feedback = appSchema.table("feedback", {
  id: text("id").primaryKey(),
  requestId: text("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // 'classification' | 'action' | 'answer'
  aiValue: text("ai_value").notNull(),
  humanValue: text("human_value").notNull(),
  reason: text("reason").notNull(),
  userId: text("user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const failureInjections = appSchema.table("failure_injections", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ==================== SANDBOX SCHEMA ====================

export const sandboxAgents = sandboxSchema.table("agents", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  team: text("team").notNull(), // 'Team A' | 'Team B'
});

export const sandboxAccounts = sandboxSchema.table("accounts", {
  id: text("id").primaryKey(),
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  dpd: integer("dpd").notNull(),
  outstanding: integer("outstanding").notNull(),
});

export const sandboxPayments = sandboxSchema.table("payments", {
  id: serial("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => sandboxAccounts.id),
  agentId: text("agent_id")
    .notNull()
    .references(() => sandboxAgents.id),
  amountInr: integer("amount_inr").notNull(),
  status: text("status").notNull(), // 'SUCCESS' | 'FAILED' | 'REVERSED' | 'PENDING'
  channel: text("channel").notNull(), // 'UPI' | 'NACH' | 'CASH'
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
});

export const sandboxCallAttempts = sandboxSchema.table("call_attempts", {
  id: serial("id").primaryKey(),
  agentId: text("agent_id")
    .notNull()
    .references(() => sandboxAgents.id),
  accountId: text("account_id")
    .notNull()
    .references(() => sandboxAccounts.id),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  durationS: integer("duration_s").notNull(),
  outcome: text("outcome").notNull(), // 'connected' | 'no_answer' | 'blocked' | 'ptp'
  blockReason: text("block_reason"),
});
