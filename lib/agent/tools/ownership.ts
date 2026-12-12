/**
 * Why this file exists:
 * Implements ownership and follow-up tools: notifying requesters, requesting
 * validation, reopening failed resolutions, scheduling follow-ups, and fallback ticketing.
 */
import { z } from "zod";
import { tool } from "ai";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLog,
  followUps,
  messages,
  requests,
  ticketEvents,
  tickets,
} from "@/lib/db/schema";
import { newId } from "@/lib/utils";
import { checkStatusTransition } from "@/lib/agent/policy";
import type { ToolContext, ToolResult } from "./types";

async function withOwnershipAudit<T>(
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
      error: err instanceof Error ? err.message : "Ownership tool error",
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

export function createOwnershipTools(ctx: ToolContext) {
  return {
    notify_requester: tool({
      description:
        "Send a progress update or resolution explanation to the requester in the request chat.",
      inputSchema: z.object({
        message: z.string(),
      }),
      execute: async (input) =>
        withOwnershipAudit(ctx, "notify_requester", input, async () => {
          const msgId = newId("msg");
          await db.insert(messages).values({
            id: msgId,
            requestId: ctx.requestId,
            authorType: "agent",
            authorId: "agent",
            content: input.message,
          });
          return { ok: true, data: { message_id: msgId } };
        }),
    }),

    request_validation: tool({
      description:
        "Move the request to 'awaiting_validation' and ask the requester to confirm the fix or resolution works.",
      inputSchema: z.object({
        message: z.string(),
      }),
      execute: async (input) =>
        withOwnershipAudit(ctx, "request_validation", input, async () => {
          const reqRows = await db
            .select()
            .from(requests)
            .where(eq(requests.id, ctx.requestId))
            .limit(1);
          if (reqRows.length === 0) {
            return { ok: false, error: "Request not found" };
          }
          const gate = checkStatusTransition(
            reqRows[0].status,
            "awaiting_validation"
          );
          if (!gate.allowed) {
            return { ok: false, error: gate.reason };
          }

          await db
            .update(requests)
            .set({ status: "awaiting_validation", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          await db.insert(messages).values({
            id: newId("msg"),
            requestId: ctx.requestId,
            authorType: "agent",
            authorId: "agent",
            content: input.message,
          });

          return { ok: true, data: { status: "awaiting_validation" } };
        }),
    }),

    reopen: tool({
      description:
        "Reopen a request when the requester reports the resolution did not work.",
      inputSchema: z.object({
        reason: z.string(),
      }),
      execute: async (input) =>
        withOwnershipAudit(ctx, "reopen", input, async () => {
          const reqRows = await db
            .select()
            .from(requests)
            .where(eq(requests.id, ctx.requestId))
            .limit(1);
          if (reqRows.length === 0) {
            return { ok: false, error: "Request not found" };
          }
          const gate = checkStatusTransition(reqRows[0].status, "reopened");
          if (!gate.allowed) {
            return { ok: false, error: gate.reason };
          }

          await db
            .update(requests)
            .set({ status: "reopened", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return { ok: true, data: { status: "reopened", reason: input.reason } };
        }),
    }),

    schedule_follow_up: tool({
      description:
        "Schedule a follow-up reminder for a stakeholder, approver, or assignee.",
      inputSchema: z.object({
        target_user_id: z.string(),
        message: z.string(),
        due_in_hours: z.number().min(1).max(168),
      }),
      execute: async (input) =>
        withOwnershipAudit(ctx, "schedule_follow_up", input, async () => {
          const id = newId("fup");
          const dueAt = new Date(
            Date.now() + input.due_in_hours * 60 * 60 * 1000
          );
          await db.insert(followUps).values({
            id,
            requestId: ctx.requestId,
            targetUserId: input.target_user_id,
            message: input.message,
            dueAt,
            status: "pending",
          });
          return { ok: true, data: { follow_up_id: id, due_at: dueAt } };
        }),
    }),

    create_ticket: tool({
      description:
        "Create a standalone engineering/ops ticket when an issue is outside the sandbox or cannot be autonomously patched.",
      inputSchema: z.object({
        title: z.string(),
        description: z.string(),
        type: z.enum(["bug", "ops", "external"]),
      }),
      execute: async (input) =>
        withOwnershipAudit(ctx, "create_ticket", input, async () => {
          const tId = newId("tkt");
          await db.insert(tickets).values({
            id: tId,
            requestId: ctx.requestId,
            title: input.title,
            description: input.description,
            acceptanceCriteria: `Type: ${input.type}`,
            status: "todo",
          });
          await db.insert(ticketEvents).values({
            id: newId("tev"),
            ticketId: tId,
            fromStatus: "none",
            toStatus: "todo",
            actor: "agent",
            note: "Standalone ticket created",
          });
          return { ok: true, data: { ticket_id: tId } };
        }),
    }),
  };
}
