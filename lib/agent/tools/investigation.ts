/**
 * Why this file exists:
 * Provides read-only sandbox investigation tools (logs, APIs, SQL, source, config)
 * plus evidence and hypothesis tracking, gated by Policy Rule 2 for bugs.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { tool } from "ai";
import { and, eq, isNull } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import {
  auditLog,
  evidence,
  facts,
  failureInjections,
  hypotheses,
  requests,
} from "@/lib/db/schema";
import { newId } from "@/lib/utils";
import { checkBugInvestigationFacts } from "@/lib/agent/policy";
import {
  listSandboxFiles,
  readSandboxFile,
  resolveSandboxPath,
  validateSandboxSql,
} from "@/lib/sandbox/runtime";
import { callSandboxEndpoint } from "@/lib/sandbox/api";
import type { ToolContext, ToolResult } from "./types";

async function withInvestigationAudit<T>(
  ctx: ToolContext,
  toolName: string,
  input: unknown,
  fn: () => Promise<ToolResult<T>>,
  skipFactGate = false
): Promise<ToolResult<T>> {
  const start = Date.now();
  let result: ToolResult<T>;
  try {
    if (!skipFactGate) {
      const [reqRows, factRows] = await Promise.all([
        db.select().from(requests).where(eq(requests.id, ctx.requestId)).limit(1),
        db
          .select()
          .from(facts)
          .where(and(eq(facts.requestId, ctx.requestId), isNull(facts.supersededBy))),
      ]);
      const gate = checkBugInvestigationFacts(
        toolName,
        reqRows[0]?.classification ?? null,
        factRows.map((f) => f.key)
      );
      if (!gate.allowed) {
        result = { ok: false, error: gate.reason };
        await db.insert(auditLog).values({
          id: newId("aud"),
          requestId: ctx.requestId,
          runId: ctx.runId,
          actor: "agent",
          action: "policy_refusal",
          tool: toolName,
          input: input as Record<string, unknown>,
          output: { error: result.error },
          ok: false,
          error: result.error,
          latencyMs: Date.now() - start,
        });
        return result;
      }
    }

    result = await fn();
  } catch (err) {
    result = {
      ok: false,
      error: err instanceof Error ? err.message : "Investigation tool error",
    };
  }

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
    latencyMs: Date.now() - start,
  });

  return result;
}

export function createInvestigationTools(ctx: ToolContext) {
  return {
    read_logs: tool({
      description:
        "Read structured JSONL logs for a sandbox service ('collections-service' or 'dialer-service').",
      inputSchema: z.object({
        service: z.enum(["collections-service", "dialer-service"]),
        level: z.string().optional(),
        contains: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      execute: async (input) =>
        withInvestigationAudit(ctx, "read_logs", input, async () => {
          const inj = await db
            .select()
            .from(failureInjections)
            .where(eq(failureInjections.key, "tool_timeout_logs"))
            .limit(1);
          if (inj[0]?.enabled) {
            return {
              ok: false,
              error:
                "Log service timed out after 3000ms (injected tool_timeout_logs). Try other evidence sources (DB, API, source, config).",
            };
          }

          const logPath = resolveSandboxPath(`sandbox/logs/${input.service}.jsonl`);
          const lines = fs
            .readFileSync(logPath, "utf8")
            .split("\n")
            .filter(Boolean)
            .map((l) => JSON.parse(l) as Record<string, unknown>);

          const filtered = lines.filter((row) => {
            if (input.level && row.level !== input.level) return false;
            if (
              input.contains &&
              !JSON.stringify(row)
                .toLowerCase()
                .includes(input.contains.toLowerCase())
            ) {
              return false;
            }
            return true;
          });

          return {
            ok: true,
            data: filtered.slice(-(input.limit ?? 30)),
          };
        }),
    }),

    call_sandbox_api: tool({
      description:
        "Call an allowlisted sandbox API endpoint (/api/sandbox/collections/dashboard, /api/sandbox/collections/finance, /api/sandbox/dialer/check).",
      inputSchema: z.object({
        endpoint: z.string(),
        params: z.record(z.string()).optional(),
      }),
      execute: async (input) =>
        withInvestigationAudit(ctx, "call_sandbox_api", input, async () => {
          return callSandboxEndpoint(input.endpoint, input.params ?? {});
        }),
    }),

    query_sandbox_db: tool({
      description:
        "Run a read-only SELECT query against the sandbox schema (tables: agents, accounts, payments, call_attempts). Max 200 rows, 3s timeout.",
      inputSchema: z.object({
        sql: z.string(),
      }),
      execute: async (input) =>
        withInvestigationAudit(ctx, "query_sandbox_db", input, async () => {
          const check = validateSandboxSql(input.sql);
          if (!check.valid) {
            return { ok: false, error: check.reason };
          }

          const inj = await db
            .select()
            .from(failureInjections)
            .where(eq(failureInjections.key, "db_slow"))
            .limit(1);
          if (inj[0]?.enabled) {
            return {
              ok: false,
              error:
                "canceling statement due to statement timeout (injected db_slow)",
            };
          }

          const client = await pool.connect();
          try {
            await client.query("BEGIN READ ONLY");
            await client.query("SET LOCAL statement_timeout = '3000'");
            await client.query("SET LOCAL search_path = sandbox");
            const res = await client.query(input.sql);
            await client.query("COMMIT");
            return {
              ok: true,
              data: {
                rowCount: res.rowCount,
                rows: res.rows.slice(0, 200),
                truncated: (res.rows?.length ?? 0) > 200,
              },
            };
          } catch (err) {
            await client.query("ROLLBACK").catch(() => {});
            return {
              ok: false,
              error: err instanceof Error ? err.message : "SQL error",
            };
          } finally {
            client.release();
          }
        }),
    }),

    list_source_files: tool({
      description:
        "List source, test, and config files for a sandbox service ('collections-service' or 'dialer-service').",
      inputSchema: z.object({
        service: z.enum(["collections-service", "dialer-service"]),
      }),
      execute: async (input) =>
        withInvestigationAudit(ctx, "list_source_files", input, async () => {
          return { ok: true, data: listSandboxFiles(input.service) };
        }),
    }),

    read_source: tool({
      description:
        "Read a source or test file inside sandbox/ (overlays any merged PR patches).",
      inputSchema: z.object({
        path: z.string(),
      }),
      execute: async (input) =>
        withInvestigationAudit(ctx, "read_source", input, async () => {
          const content = await readSandboxFile(input.path);
          return { ok: true, data: { path: input.path, content } };
        }),
    }),

    read_config: tool({
      description:
        "Read all JSON config files for a sandbox service ('collections-service' or 'dialer-service').",
      inputSchema: z.object({
        service: z.enum(["collections-service", "dialer-service"]),
      }),
      execute: async (input) =>
        withInvestigationAudit(ctx, "read_config", input, async () => {
          const cfgDir = resolveSandboxPath(`sandbox/${input.service}/config`);
          const files = fs.readdirSync(cfgDir).filter((f) => f.endsWith(".json"));
          const configs: Record<string, unknown> = {};
          for (const f of files) {
            configs[f] = JSON.parse(
              fs.readFileSync(path.join(cfgDir, f), "utf8")
            );
          }
          return { ok: true, data: configs };
        }),
    }),

    record_evidence: tool({
      description:
        "Persist a verified piece of evidence (log, db, api, source, config) and get an evidence ID to cite in hypotheses.",
      inputSchema: z.object({
        kind: z.enum(["log", "db", "api", "source", "config"]),
        summary: z.string(),
        raw_ref: z.record(z.unknown()).optional(),
      }),
      execute: async (input) =>
        withInvestigationAudit(
          ctx,
          "record_evidence",
          input,
          async () => {
            const id = newId("ev");
            await db.insert(evidence).values({
              id,
              requestId: ctx.requestId,
              kind: input.kind,
              summary: input.summary,
              rawRef: input.raw_ref ?? {},
            });
            return { ok: true, data: { id, kind: input.kind, summary: input.summary } };
          },
          true
        ),
    }),

    record_hypothesis: tool({
      description:
        "Record a root-cause hypothesis backed by evidence_ids.",
      inputSchema: z.object({
        statement: z.string(),
        evidence_ids: z.array(z.string()).min(1),
        confidence: z.number().min(0).max(1),
      }),
      execute: async (input) =>
        withInvestigationAudit(
          ctx,
          "record_hypothesis",
          input,
          async () => {
            const id = newId("hyp");
            await db.insert(hypotheses).values({
              id,
              requestId: ctx.requestId,
              statement: input.statement,
              evidenceIds: input.evidence_ids,
              confidence: input.confidence,
              status: "open",
            });
            return { ok: true, data: { id, statement: input.statement } };
          },
          true
        ),
    }),

    reject_hypothesis: tool({
      description:
        "Mark an earlier hypothesis as rejected when tests or new evidence disprove it.",
      inputSchema: z.object({
        id: z.string(),
        reason: z.string(),
      }),
      execute: async (input) =>
        withInvestigationAudit(
          ctx,
          "reject_hypothesis",
          input,
          async () => {
            await db
              .update(hypotheses)
              .set({ status: "rejected", rejectionReason: input.reason })
              .where(
                and(
                  eq(hypotheses.id, input.id),
                  eq(hypotheses.requestId, ctx.requestId)
                )
              );
            return { ok: true, data: { id: input.id, status: "rejected" } };
          },
          true
        ),
    }),
  };
}
