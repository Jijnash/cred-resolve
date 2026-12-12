/**
 * Why this file exists:
 * Implements sandbox code patching, node:vm test execution, local PR creation,
 * and escalation packet assembly, all strictly bounded by Policy Rules 3, 4, 5.
 */
import { z } from "zod";
import { tool } from "ai";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  approvals,
  auditLog,
  escalations,
  evidence,
  failureInjections,
  hypotheses,
  patches,
  pullRequests,
  requests,
  testRuns,
} from "@/lib/db/schema";
import { config } from "@/lib/config";
import { newId } from "@/lib/utils";
import {
  checkFixAttempts,
  checkPatchPath,
  checkPrCreation,
} from "@/lib/agent/policy";
import {
  computeSimpleDiff,
  readSandboxFile,
  runSandboxTests,
} from "@/lib/sandbox/runtime";
import type { ToolContext, ToolResult } from "./types";

async function withFixAudit<T>(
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
      error: err instanceof Error ? err.message : "Fix tool error",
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

export function createFixTools(ctx: ToolContext) {
  return {
    propose_patch: tool({
      description:
        "Propose a full-file replacement patch under sandbox/<service>/src/. Cannot edit tests/ or config/. Subject to MAX_FIX_ATTEMPTS.",
      inputSchema: z.object({
        path: z.string(),
        new_content: z.string(),
        rationale: z.string(),
        hypothesis_id: z.string().optional(),
      }),
      execute: async (input) =>
        withFixAudit(ctx, "propose_patch", input, async () => {
          const pathCheck = checkPatchPath(input.path);
          if (!pathCheck.allowed) {
            return { ok: false, error: pathCheck.reason };
          }

          const existingPatches = await db
            .select()
            .from(patches)
            .where(eq(patches.requestId, ctx.requestId));

          const attemptCheck = checkFixAttempts(
            existingPatches.length,
            config.maxFixAttempts
          );
          if (!attemptCheck.allowed) {
            return { ok: false, error: attemptCheck.reason };
          }

          const oldContent = await readSandboxFile(input.path);
          const diff = computeSimpleDiff(oldContent, input.new_content);
          const patchId = newId("pat");

          await db.insert(patches).values({
            id: patchId,
            requestId: ctx.requestId,
            hypothesisId: input.hypothesis_id ?? null,
            attemptNo: existingPatches.length + 1,
            path: input.path.replace(/\\/g, "/"),
            oldContent,
            newContent: input.new_content,
            diff,
            rationale: input.rationale,
          });

          await db
            .update(requests)
            .set({ status: "fix_proposed", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: {
              patch_id: patchId,
              attempt_no: existingPatches.length + 1,
              path: input.path,
            },
          };
        }),
    }),

    run_tests: tool({
      description:
        "Run the fixed sandbox test suite against a proposed patch inside node:vm.",
      inputSchema: z.object({
        patch_id: z.string(),
      }),
      execute: async (input) =>
        withFixAudit(ctx, "run_tests", input, async () => {
          const patchRows = await db
            .select()
            .from(patches)
            .where(eq(patches.id, input.patch_id))
            .limit(1);
          if (patchRows.length === 0) {
            return { ok: false, error: "Patch not found" };
          }
          const patch = patchRows[0];

          const inj = await db
            .select()
            .from(failureInjections)
            .where(eq(failureInjections.key, "tests_always_fail"))
            .limit(1);
          if (inj[0]?.enabled) {
            const trId = newId("tst");
            await db.insert(testRuns).values({
              id: trId,
              patchId: patch.id,
              passed: 0,
              failed: 1,
              results: [
                {
                  name: "CI runner infrastructure",
                  ok: false,
                  error: "CI runner crashed (injected tests_always_fail)",
                },
              ],
              durationMs: 50,
            });
            return {
              ok: false,
              error:
                "CI infrastructure failure: test runner crashed (injected tests_always_fail). Do not keep retrying patches; escalate as CI broken.",
            };
          }

          const parts = patch.path.split("/");
          const service = parts[1] || "collections-service";

          const testRes = await runSandboxTests({
            service,
            overridePath: patch.path,
            overrideContent: patch.newContent,
          });

          const trId = newId("tst");
          await db.insert(testRuns).values({
            id: trId,
            patchId: patch.id,
            passed: testRes.passed,
            failed: testRes.failed,
            results: testRes.results,
            durationMs: testRes.durationMs,
          });

          return {
            ok: true,
            data: {
              test_run_id: trId,
              patch_id: patch.id,
              passed: testRes.passed,
              failed: testRes.failed,
              results: testRes.results,
            },
          };
        }),
    }),

    create_pull_request: tool({
      description:
        "Create a local Pull Request for engineer review. Policy requires the latest test run for this patch to be 100% green.",
      inputSchema: z.object({
        patch_id: z.string(),
        title: z.string(),
        body: z.string(),
      }),
      execute: async (input) =>
        withFixAudit(ctx, "create_pull_request", input, async () => {
          const runs = await db
            .select()
            .from(testRuns)
            .where(eq(testRuns.patchId, input.patch_id))
            .orderBy(desc(testRuns.createdAt))
            .limit(1);

          const latest = runs[0]
            ? { passed: runs[0].passed, failed: runs[0].failed }
            : null;
          const gate = checkPrCreation(latest);
          if (!gate.allowed) {
            return { ok: false, error: gate.reason };
          }

          const prId = newId("pr");
          await db.insert(pullRequests).values({
            id: prId,
            requestId: ctx.requestId,
            patchId: input.patch_id,
            title: input.title,
            body: input.body,
            status: "open",
          });

          await db.insert(approvals).values({
            id: newId("apr"),
            requestId: ctx.requestId,
            kind: "pr",
            refId: prId,
            requestedRole: "engineer",
            status: "pending",
            note: input.title,
          });

          await db
            .update(requests)
            .set({ status: "pr_open", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: {
              pr_id: prId,
              status: "open",
              awaiting_role: "engineer",
            },
          };
        }),
    }),

    escalate: tool({
      description:
        "Escalate an unresolved issue to a human owner with a complete investigation packet assembled from DB records.",
      inputSchema: z.object({
        summary: z.string(),
        recommended_owner_role: z.enum(["engineer", "pm", "admin"]),
      }),
      execute: async (input) =>
        withFixAudit(ctx, "escalate", input, async () => {
          const [evRows, hypRows, patchRows] = await Promise.all([
            db
              .select()
              .from(evidence)
              .where(eq(evidence.requestId, ctx.requestId)),
            db
              .select()
              .from(hypotheses)
              .where(eq(hypotheses.requestId, ctx.requestId)),
            db
              .select()
              .from(patches)
              .where(eq(patches.requestId, ctx.requestId)),
          ]);

          const escId = newId("esc");
          const packet = {
            summary: input.summary,
            evidence: evRows.map((e) => ({
              id: e.id,
              kind: e.kind,
              summary: e.summary,
            })),
            hypotheses: hypRows.map((h) => ({
              id: h.id,
              status: h.status,
              statement: h.statement,
              rejectionReason: h.rejectionReason,
            })),
            patches_attempted: patchRows.map((p) => ({
              id: p.id,
              attemptNo: p.attemptNo,
              path: p.path,
              rationale: p.rationale,
            })),
          };

          await db.insert(escalations).values({
            id: escId,
            requestId: ctx.requestId,
            packet,
            ownerRole: input.recommended_owner_role,
          });

          await db
            .update(requests)
            .set({ status: "escalated", updatedAt: new Date() })
            .where(eq(requests.id, ctx.requestId));

          return {
            ok: true,
            data: {
              escalation_id: escId,
              owner_role: input.recommended_owner_role,
              packet,
            },
          };
        }),
    }),
  };
}
