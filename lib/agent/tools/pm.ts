/**
 * Why this file exists:
 * Implements Product Management tools: immutable PRD versioning, requirement tracking,
 * conflict flagging, approval requests (Policy Rule 6), ticket creation (Rule 7),
 * and config-change proposals.
 */
import { z } from "zod";
import { tool } from "ai";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  approvals,
  auditLog,
  conflicts,
  prds,
  prdVersions,
  requests,
  requirements,
  ticketEvents,
  tickets,
} from "@/lib/db/schema";
import { newId } from "@/lib/utils";
import {
  checkCreateTickets,
  checkPrdApprovalRequest,
} from "@/lib/agent/policy";
import type { ToolContext, ToolResult } from "./types";

const PRD_SECTION_KEYS = [
  "problem",
  "affected_users",
  "current_state_and_baseline",
  "business_impact",
  "goals_and_success_metrics",
  "proposed_solution",
  "alternatives_considered",
  "edge_cases",
  "dependencies",
  "out_of_scope",
  "open_questions",
  "assumptions",
  "acceptance_criteria",
] as const;

async function withPmAudit<T>(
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
      error: err instanceof Error ? err.message : "PM tool error",
    };
  }

  await db.insert(auditLog).values({
    id: newId("aud"),
    requestId: ctx.requestId,
    runId: ctx.runId,
    actor: "agent",
    action: result.ok ? "tool_call" : "policy_or_tool_error",
    tool: toolName,
    input: input as Record<string, unknown>,
    output: (result.ok ? result.data : { error: result.error }) as Record<
      string,
      unknown
    >,
    ok: result.ok,
    error: result.ok ? null : result.error ?? "Failed",
    latencyMs: Date.now() - start,
  });

  return result;
}

export function createPmTools(ctx: ToolContext) {
  return {
    upsert_prd: tool({
      description:
        "Create a new PRD (version 1) for this request if one does not exist, or return the existing PRD.",
      inputSchema: z.object({
        title: z.string(),
      }),
      execute: async (input) =>
        withPmAudit<Record<string, unknown>>(ctx, "upsert_prd", input, async () => {
          const existing = await db
            .select()
            .from(prds)
            .where(eq(prds.requestId, ctx.requestId))
            .limit(1);

          if (existing.length > 0) {
            return {
              ok: true,
              data: {
                prd_id: existing[0].id,
                version: existing[0].currentVersion,
                status: existing[0].status,
              },
            };
          }

          const prdId = newId("prd");
          const verId = newId("prdv");
          const emptySections: Record<string, unknown> = {};
          for (const k of PRD_SECTION_KEYS) {
            emptySections[k] = "";
          }

          await db.insert(prds).values({
            id: prdId,
            requestId: ctx.requestId,
            title: input.title,
            status: "draft",
            currentVersion: 1,
          });

          await db.insert(prdVersions).values({
            id: verId,
            prdId,
            version: 1,
            sections: emptySections,
            changeNote: "Initial PRD created",
            createdBy: "agent",
          });

          await db
            .update(requests)
            .set({ status: "defining", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: { prd_id: prdId, prd_version_id: verId, version: 1, status: "draft" },
          };
        }),
    }),

    update_prd_section: tool({
      description:
        "Update a section of the PRD, creating a new immutable PRD version. For 'goals_and_success_metrics', include baseline, target, and how measured. For 'assumptions', mark each as [confirmed] or [unconfirmed].",
      inputSchema: z.object({
        prd_id: z.string(),
        section: z.enum(PRD_SECTION_KEYS),
        content: z.string(),
        source_fact_ids: z.array(z.string()).optional(),
        change_note: z.string().optional(),
      }),
      execute: async (input) =>
        withPmAudit(ctx, "update_prd_section", input, async () => {
          const prdRows = await db
            .select()
            .from(prds)
            .where(eq(prds.id, input.prd_id))
            .limit(1);
          if (prdRows.length === 0) {
            return { ok: false, error: "PRD not found" };
          }
          const prd = prdRows[0];

          const latestVer = await db
            .select()
            .from(prdVersions)
            .where(eq(prdVersions.prdId, prd.id))
            .orderBy(desc(prdVersions.version))
            .limit(1);

          const prevSections =
            (latestVer[0]?.sections as Record<string, unknown>) ?? {};
          const nextSections = {
            ...prevSections,
            [input.section]: input.content,
          };
          const nextVersion = prd.currentVersion + 1;
          const verId = newId("prdv");

          await db.insert(prdVersions).values({
            id: verId,
            prdId: prd.id,
            version: nextVersion,
            sections: nextSections,
            changeNote:
              input.change_note || `Updated section '${input.section}'`,
            createdBy: "agent",
          });

          await db
            .update(prds)
            .set({ currentVersion: nextVersion, updatedAt: new Date() })
            .where(eq(prds.id, prd.id));

          return {
            ok: true,
            data: {
              prd_id: prd.id,
              prd_version_id: verId,
              version: nextVersion,
              section: input.section,
            },
          };
        }),
    }),

    add_requirement: tool({
      description:
        "Add a stakeholder requirement to a PRD. Returns existing requirements so you can check for contradictions with agreed requirements and call flag_conflict if needed.",
      inputSchema: z.object({
        prd_id: z.string(),
        text: z.string(),
        stakeholder_user_id: z.string(),
        rationale: z.string(),
      }),
      execute: async (input) =>
        withPmAudit(ctx, "add_requirement", input, async () => {
          const existingReqs = await db
            .select()
            .from(requirements)
            .where(eq(requirements.prdId, input.prd_id));

          const reqId = newId("reqm");
          await db.insert(requirements).values({
            id: reqId,
            prdId: input.prd_id,
            text: input.text,
            stakeholderId: input.stakeholder_user_id,
            status: "proposed",
            rationale: input.rationale,
          });

          return {
            ok: true,
            data: {
              requirement_id: reqId,
              existing_requirements: existingReqs.map((r) => ({
                id: r.id,
                status: r.status,
                stakeholder_id: r.stakeholderId,
                text: r.text,
              })),
            },
          };
        }),
    }),

    flag_conflict: tool({
      description:
        "Flag a contradiction between two requirements without overwriting an agreed requirement. Blocks PRD approval until a PM resolves it.",
      inputSchema: z.object({
        requirement_a_id: z.string(),
        requirement_b_id: z.string(),
        explanation: z.string(),
        question_for_decider: z.string(),
      }),
      execute: async (input) =>
        withPmAudit(ctx, "flag_conflict", input, async () => {
          const reqA = await db
            .select()
            .from(requirements)
            .where(eq(requirements.id, input.requirement_a_id))
            .limit(1);
          const reqB = await db
            .select()
            .from(requirements)
            .where(eq(requirements.id, input.requirement_b_id))
            .limit(1);

          if (reqA.length === 0 || reqB.length === 0) {
            return { ok: false, error: "One or both requirements not found" };
          }

          // Never overwrite an 'agreed' requirement's status; mark 'proposed' side as 'conflicted'
          if (reqA[0].status !== "agreed") {
            await db
              .update(requirements)
              .set({ status: "conflicted" })
              .where(eq(requirements.id, reqA[0].id));
          }
          if (reqB[0].status !== "agreed") {
            await db
              .update(requirements)
              .set({ status: "conflicted" })
              .where(eq(requirements.id, reqB[0].id));
          }

          const conflictId = newId("cnf");
          await db.insert(conflicts).values({
            id: conflictId,
            prdId: reqA[0].prdId,
            requirementAId: reqA[0].id,
            requirementBId: reqB[0].id,
            explanation: input.explanation,
            questionForDecider: input.question_for_decider,
            status: "open",
          });

          return {
            ok: true,
            data: {
              conflict_id: conflictId,
              status: "open",
              message: "Conflict flagged; PM decision required before approval.",
            },
          };
        }),
    }),

    request_approval: tool({
      description:
        "Request PM approval for a PRD version. Blocked by Policy Rule 6 if there are open conflicts or empty required sections.",
      inputSchema: z.object({
        prd_version_id: z.string(),
        approver_role: z.enum(["pm", "engineer", "admin"]).default("pm"),
        note: z.string(),
      }),
      execute: async (input) =>
        withPmAudit(ctx, "request_approval", input, async () => {
          const verRows = await db
            .select()
            .from(prdVersions)
            .where(eq(prdVersions.id, input.prd_version_id))
            .limit(1);
          if (verRows.length === 0) {
            return { ok: false, error: "PRD version not found" };
          }
          const ver = verRows[0];

          const openConfs = await db
            .select()
            .from(conflicts)
            .where(
              and(eq(conflicts.prdId, ver.prdId), eq(conflicts.status, "open"))
            );

          const gate = checkPrdApprovalRequest({
            openConflictsCount: openConfs.length,
            sections: ver.sections,
          });
          if (!gate.allowed) {
            return { ok: false, error: gate.reason };
          }

          const aprId = newId("apr");
          await db.insert(approvals).values({
            id: aprId,
            requestId: ctx.requestId,
            kind: "prd",
            refId: ver.id,
            requestedRole: input.approver_role,
            status: "pending",
            note: input.note,
          });

          await db
            .update(prds)
            .set({ status: "awaiting_approval", updatedAt: new Date() })
            .where(eq(prds.id, ver.prdId));

          await db
            .update(requests)
            .set({ status: "awaiting_approval", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: {
              approval_id: aprId,
              prd_version_id: ver.id,
              awaiting_role: input.approver_role,
            },
          };
        }),
    }),

    create_tickets: tool({
      description:
        "Create actionable engineering tickets from an approved PRD version (enforces Policy Rule 7).",
      inputSchema: z.object({
        prd_version_id: z.string(),
        tickets: z
          .array(
            z.object({
              title: z.string(),
              description: z.string(),
              acceptance_criteria: z.string(),
              blocked_by: z.string().optional(),
            })
          )
          .min(1),
      }),
      execute: async (input) =>
        withPmAudit(ctx, "create_tickets", input, async () => {
          const verRows = await db
            .select()
            .from(prdVersions)
            .where(eq(prdVersions.id, input.prd_version_id))
            .limit(1);
          if (verRows.length === 0) {
            return { ok: false, error: "PRD version not found" };
          }

          const prdRows = await db
            .select()
            .from(prds)
            .where(eq(prds.id, verRows[0].prdId))
            .limit(1);
          const gate = checkCreateTickets(prdRows[0]?.status ?? null);
          if (!gate.allowed) {
            return { ok: false, error: gate.reason };
          }

          const createdIds: string[] = [];
          for (const t of input.tickets) {
            const tId = newId("tkt");
            await db.insert(tickets).values({
              id: tId,
              requestId: ctx.requestId,
              prdVersionId: input.prd_version_id,
              title: t.title,
              description: t.description,
              acceptanceCriteria: t.acceptance_criteria,
              status: "todo",
              blockedBy: t.blocked_by ?? null,
            });
            await db.insert(ticketEvents).values({
              id: newId("tev"),
              ticketId: tId,
              fromStatus: "none",
              toStatus: "todo",
              actor: "agent",
              note: "Created from approved PRD",
            });
            createdIds.push(tId);
          }

          await db
            .update(requests)
            .set({ status: "in_progress", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return { ok: true, data: { ticket_ids: createdIds } };
        }),
    }),

    propose_config_change: tool({
      description:
        "Propose a configuration change (e.g., Team B dialer calling window) that requires PM/Compliance approval.",
      inputSchema: z.object({
        service: z.string(),
        key: z.string(),
        current: z.string(),
        proposed: z.string(),
        justification: z.string(),
      }),
      execute: async (input) =>
        withPmAudit(ctx, "propose_config_change", input, async () => {
          const aprId = newId("apr");
          await db.insert(approvals).values({
            id: aprId,
            requestId: ctx.requestId,
            kind: "config_change",
            refId: `${input.service}:${input.key}`,
            requestedRole: "pm",
            status: "pending",
            note: `Change ${input.service} ${input.key} from ${input.current} to ${input.proposed}. Justification: ${input.justification}`,
          });

          await db
            .update(requests)
            .set({ status: "awaiting_approval", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: {
              approval_id: aprId,
              awaiting_role: "pm",
              proposed: input.proposed,
            },
          };
        }),
    }),
  };
}
