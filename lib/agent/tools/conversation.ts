/**
 * Why this file exists:
 * Implements the core conversation, requirement-gathering, classification,
 * knowledge search, and duplicate-detection tools for the agent loop.
 */
import { z } from "zod";
import { tool } from "ai";
import { and, desc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLog,
  classificationHistory,
  facts,
  failureInjections,
  knowledgeItems,
  messages,
  requests,
} from "@/lib/db/schema";
import { newId } from "@/lib/utils";
import { checkStatusTransition } from "@/lib/agent/policy";
import type { ToolContext, ToolResult } from "./types";

async function withAudit<T>(
  ctx: ToolContext,
  toolName: string,
  input: unknown,
  fn: () => Promise<ToolResult<T>>
): Promise<ToolResult<T>> {
  const start = Date.now();
  let result: ToolResult<T>;
  try {
    result = await fn();
  } catch (err) {
    result = {
      ok: false,
      error: err instanceof Error ? err.message : "Unknown tool error",
    };
  }
  const latencyMs = Date.now() - start;

  await db.insert(auditLog).values({
    id: newId("aud"),
    requestId: ctx.requestId,
    runId: ctx.runId,
    actor: "agent",
    action: "tool_call",
    tool: toolName,
    input: input as Record<string, unknown>,
    output: (result.ok ? result.data : { error: result.error }) as Record<
      string,
      unknown
    >,
    ok: result.ok,
    error: result.ok ? null : result.error ?? "Failed",
    latencyMs,
  });

  return result;
}

export function createConversationTools(ctx: ToolContext) {
  return {
    ask_user: tool({
      description:
        "Ask the requester 1 to 3 concise, contextual follow-up questions to gather missing facts or clarify ambiguities. Calling this ends your current turn.",
      inputSchema: z.object({
        questions: z.array(z.string()).min(1).max(3),
        why: z.string().describe("Brief reason why these questions are needed"),
      }),
      execute: async (input) =>
        withAudit(ctx, "ask_user", input, async () => {
          const reqRows = await db
            .select()
            .from(requests)
            .where(eq(requests.id, ctx.requestId))
            .limit(1);
          const req = reqRows[0];
          if (req && req.status === "new") {
            await db
              .update(requests)
              .set({ status: "gathering", updatedAt: new Date() })
              .where(eq(requests.id, ctx.requestId));
          }

          const content =
            input.questions.length === 1
              ? input.questions[0]
              : input.questions.map((q, i) => `${i + 1}. ${q}`).join("\n");

          await db.insert(messages).values({
            id: newId("msg"),
            requestId: ctx.requestId,
            authorType: "agent",
            authorId: "agent",
            content,
            questions: input.questions,
          });

          ctx.onAskUser?.(input.questions, input.why);
          return { ok: true, data: { asked: input.questions } };
        }),
    }),

    record_fact: tool({
      description:
        "Store a structured fact learned from the user, evidence, or knowledge base. Use keys like 'expected', 'actual', 'affected_users', 'timeframe', 'comparison_source', 'scope', 'impact'.",
      inputSchema: z.object({
        key: z.string(),
        value: z.string(),
        source: z.enum(["user", "evidence", "knowledge"]),
        confidence: z.number().min(0).max(1),
      }),
      execute: async (input) =>
        withAudit(ctx, "record_fact", input, async () => {
          const normalizedKey = input.key.trim().toLowerCase();
          const newFactId = newId("fct");

          const existing = await db
            .select()
            .from(facts)
            .where(
              and(
                eq(facts.requestId, ctx.requestId),
                eq(facts.key, normalizedKey),
                isNull(facts.supersededBy)
              )
            );

          await db.insert(facts).values({
            id: newFactId,
            requestId: ctx.requestId,
            key: normalizedKey,
            value: input.value,
            source: input.source,
            confidence: input.confidence,
          });

          for (const old of existing) {
            await db
              .update(facts)
              .set({ supersededBy: newFactId })
              .where(eq(facts.id, old.id));
          }

          return {
            ok: true,
            data: { id: newFactId, key: normalizedKey, value: input.value },
          };
        }),
    }),

    update_classification: tool({
      description:
        "Classify or re-classify the request (bug, feature, enhancement, config_ops, duplicate) with confidence, reasoning, readiness (0-1), and missing_facts.",
      inputSchema: z.object({
        type: z.enum([
          "bug",
          "feature",
          "enhancement",
          "config_ops",
          "duplicate",
        ]),
        confidence: z.number().min(0).max(1),
        reasoning: z.string(),
        evidence_ids: z.array(z.string()).optional(),
        ready_to_act: z.boolean(),
        missing_facts: z.array(z.string()),
      }),
      execute: async (input) =>
        withAudit(ctx, "update_classification", input, async () => {
          // Check failure injection: bad_classification forces first classification to 'feature'
          const injRows = await db
            .select()
            .from(failureInjections)
            .where(eq(failureInjections.key, "bad_classification"))
            .limit(1);
          const existingHistory = await db
            .select()
            .from(classificationHistory)
            .where(eq(classificationHistory.requestId, ctx.requestId));

          let effectiveType = input.type;
          let trigger =
            existingHistory.length === 0 ? "initial" : "reclassified";
          if (injRows[0]?.enabled && existingHistory.length === 0) {
            effectiveType = "feature";
            trigger = "injected_bad_classification";
          }

          const histId = newId("cls");
          await db.insert(classificationHistory).values({
            id: histId,
            requestId: ctx.requestId,
            type: effectiveType,
            confidence: input.confidence,
            reasoning: input.reasoning,
            evidenceIds: input.evidence_ids ?? [],
            trigger,
            actor: "agent",
          });

          const reqRows = await db
            .select()
            .from(requests)
            .where(eq(requests.id, ctx.requestId))
            .limit(1);
          const currentStatus = reqRows[0]?.status ?? "new";
          const nextStatus =
            currentStatus === "new" || currentStatus === "gathering"
              ? "classified"
              : currentStatus;

          await db
            .update(requests)
            .set({
              classification: effectiveType,
              confidence: input.confidence,
              readiness: input.ready_to_act ? 1 : Math.min(0.8, input.confidence),
              missingFacts: input.missing_facts,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: {
              id: histId,
              type: effectiveType,
              confidence: input.confidence,
              ready_to_act: input.ready_to_act,
              missing_facts: input.missing_facts,
            },
          };
        }),
    }),

    set_status: tool({
      description:
        "Transition the request status (validated by policy rules). E.g. investigating, defining, duplicate, awaiting_validation, escalated.",
      inputSchema: z.object({
        status: z.enum([
          "gathering",
          "classified",
          "investigating",
          "defining",
          "duplicate",
          "fix_proposed",
          "pr_open",
          "awaiting_approval",
          "approved",
          "in_progress",
          "awaiting_validation",
          "resolved",
          "reopened",
          "escalated",
          "needs_human",
        ]),
        reason: z.string(),
      }),
      execute: async (input) =>
        withAudit(ctx, "set_status", input, async () => {
          const reqRows = await db
            .select()
            .from(requests)
            .where(eq(requests.id, ctx.requestId))
            .limit(1);
          if (reqRows.length === 0) {
            return { ok: false, error: "Request not found" };
          }
          const currentStatus = reqRows[0].status;
          const decision = checkStatusTransition(currentStatus, input.status);
          if (!decision.allowed) {
            return { ok: false, error: decision.reason };
          }

          await db
            .update(requests)
            .set({ status: input.status, updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: { from: currentStatus, to: input.status, reason: input.reason },
          };
        }),
    }),

    search_knowledge: tool({
      description:
        "Search historical resolved bugs, product docs, PRDs, business rules (like CP-12), and past human feedback using Postgres full-text search.",
      inputSchema: z.object({
        query: z.string(),
        kinds: z
          .array(
            z.enum([
              "resolved_bug",
              "product_doc",
              "prd",
              "business_rule",
              "feedback",
            ])
          )
          .optional(),
      }),
      execute: async (input) =>
        withAudit(ctx, "search_knowledge", input, async () => {
          const terms = input.query
            .trim()
            .split(/\s+/)
            .filter((t) => t.length > 2)
            .slice(0, 6);

          const whereKind =
            input.kinds && input.kinds.length > 0
              ? sql`${knowledgeItems.kind} IN (${sql.join(
                  input.kinds.map((k) => sql`${k}`),
                  sql`, `
                )})`
              : sql`TRUE`;

          // Try Postgres full-text search first, fall back to ILIKE
          const ftsRows = await db
            .select()
            .from(knowledgeItems)
            .where(
              and(
                whereKind,
                sql`to_tsvector('english', ${knowledgeItems.title} || ' ' || ${knowledgeItems.body}) @@ websearch_to_tsquery('english', ${input.query})`
              )
            )
            .limit(6);

          let rows = ftsRows;
          if (rows.length === 0 && terms.length > 0) {
            const likeConditions = terms.map((t) =>
              or(
                ilike(knowledgeItems.title, `%${t}%`),
                ilike(knowledgeItems.body, `%${t}%`)
              )
            );
            rows = await db
              .select()
              .from(knowledgeItems)
              .where(and(whereKind, or(...likeConditions)))
              .limit(6);
          }

          return {
            ok: true,
            data: rows.map((r) => ({
              id: r.id,
              kind: r.kind,
              title: r.title,
              body: r.body,
              source: r.source,
              valid_from: r.validFrom,
              superseded_by: r.supersededBy,
            })),
          };
        }),
    }),

    find_similar_requests: tool({
      description:
        "Search past requests to detect duplicates or recurring issues (returns matches + whether recurring >= 2 in 30 days).",
      inputSchema: z.object({
        text: z.string(),
      }),
      execute: async (input) =>
        withAudit(ctx, "find_similar_requests", input, async () => {
          const ftsRows = await db
            .select()
            .from(requests)
            .where(
              and(
                ne(requests.id, ctx.requestId),
                sql`to_tsvector('english', coalesce(${requests.title}, '') || ' ' || coalesce(${requests.summary}, '')) @@ websearch_to_tsquery('english', ${input.text})`
              )
            )
            .orderBy(desc(requests.createdAt))
            .limit(5);

          let rows = ftsRows;
          if (rows.length === 0) {
            const words = input.text
              .split(/\s+/)
              .filter((w) => w.length > 3)
              .slice(0, 4);
            if (words.length > 0) {
              rows = await db
                .select()
                .from(requests)
                .where(
                  and(
                    ne(requests.id, ctx.requestId),
                    or(
                      ...words.map((w) =>
                        or(
                          ilike(requests.title, `%${w}%`),
                          ilike(requests.summary, `%${w}%`)
                        )
                      )
                    )
                  )
                )
                .orderBy(desc(requests.createdAt))
                .limit(5);
            }
          }

          const thirtyDaysAgo = new Date(Date.now() - 30 * 86400 * 1000);
          const recentMatches = rows.filter(
            (r) => new Date(r.createdAt) >= thirtyDaysAgo
          );

          return {
            ok: true,
            data: {
              matches: rows.map((r) => ({
                id: r.id,
                title: r.title,
                status: r.status,
                classification: r.classification,
                summary: r.summary,
                created_at: r.createdAt,
              })),
              recurring_in_30d: recentMatches.length >= 2,
            },
          };
        }),
    }),

    link_duplicate: tool({
      description:
        "Link the current request as a duplicate of an existing request and mark recurring if >= 2 similar requests in 30 days.",
      inputSchema: z.object({
        original_request_id: z.string(),
        reasoning: z.string(),
      }),
      execute: async (input) =>
        withAudit(ctx, "link_duplicate", input, async () => {
          const orig = await db
            .select()
            .from(requests)
            .where(eq(requests.id, input.original_request_id))
            .limit(1);
          if (orig.length === 0) {
            return { ok: false, error: "Original request not found" };
          }

          await db
            .update(requests)
            .set({
              classification: "duplicate",
              duplicateOf: input.original_request_id,
              recurring: true,
              status: "duplicate",
              updatedAt: new Date(),
            })
            .where(eq(requests.id, ctx.requestId));

          await db.insert(classificationHistory).values({
            id: newId("cls"),
            requestId: ctx.requestId,
            type: "duplicate",
            confidence: 0.95,
            reasoning: input.reasoning,
            evidenceIds: [],
            trigger: "linked_duplicate",
            actor: "agent",
          });

          return {
            ok: true,
            data: {
              duplicate_of: input.original_request_id,
              original_summary: orig[0].summary,
            },
          };
        }),
    }),
  };
}
