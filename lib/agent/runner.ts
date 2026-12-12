/**
 * Why this file exists:
 * Runs the single general-purpose AI agent loop for a request turn: builds compact
 * context from Postgres, calls the configured LLM with allowed tools, enforces
 * step/token budgets, retries transient LLM failures, and persists audit traces.
 */
import fs from "node:fs";
import path from "node:path";
import { generateText, stepCountIs, type ModelMessage } from "ai";
import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  agentRuns,
  approvals,
  auditLog,
  classificationHistory,
  conflicts,
  evidence,
  facts,
  failureInjections,
  feedback,
  hypotheses,
  knowledgeItems,
  messages,
  patches,
  prds,
  requests,
  testRuns,
} from "@/lib/db/schema";
import { config } from "@/lib/config";
import { estimateCostUsd, getModel } from "@/lib/llm/provider";
import type { SessionUser } from "@/lib/auth";
import { newId } from "@/lib/utils";
import { checkTokenBudget } from "./policy";
import { createAgentTools } from "./tools";

const SYSTEM_PROMPT_PATH = path.join(
  process.cwd(),
  "lib",
  "agent",
  "prompts",
  "system.md"
);

function loadBaseSystemPrompt(): string {
  return fs.readFileSync(SYSTEM_PROMPT_PATH, "utf8");
}

async function buildDynamicContext(requestId: string, latestText: string): Promise<string> {
  const [reqRows, activeFacts, clsHist, evRows, hypRows, patchRows, prdRows, pendingApprovals, fbRows] =
    await Promise.all([
      db.select().from(requests).where(eq(requests.id, requestId)).limit(1),
      db
        .select()
        .from(facts)
        .where(and(eq(facts.requestId, requestId), isNull(facts.supersededBy))),
      db
        .select()
        .from(classificationHistory)
        .where(eq(classificationHistory.requestId, requestId))
        .orderBy(desc(classificationHistory.createdAt))
        .limit(5),
      db
        .select()
        .from(evidence)
        .where(eq(evidence.requestId, requestId))
        .orderBy(desc(evidence.createdAt))
        .limit(8),
      db
        .select()
        .from(hypotheses)
        .where(eq(hypotheses.requestId, requestId))
        .orderBy(desc(hypotheses.createdAt))
        .limit(5),
      db
        .select()
        .from(patches)
        .where(eq(patches.requestId, requestId))
        .orderBy(desc(patches.createdAt))
        .limit(3),
      db.select().from(prds).where(eq(prds.requestId, requestId)).limit(1),
      db
        .select()
        .from(approvals)
        .where(and(eq(approvals.requestId, requestId), eq(approvals.status, "pending"))),
      db
        .select()
        .from(feedback)
        .orderBy(desc(feedback.createdAt))
        .limit(5),
    ]);

  const req = reqRows[0];
  if (!req) return "";

  let lastTestSummary = "none";
  if (patchRows.length > 0) {
    const tr = await db
      .select()
      .from(testRuns)
      .where(eq(testRuns.patchId, patchRows[0].id))
      .orderBy(desc(testRuns.createdAt))
      .limit(1);
    if (tr[0]) {
      lastTestSummary = `patch=${patchRows[0].id} passed=${tr[0].passed} failed=${tr[0].failed}`;
    }
  }

  let openConflictsCount = 0;
  if (prdRows[0]) {
    const openConf = await db
      .select()
      .from(conflicts)
      .where(and(eq(conflicts.prdId, prdRows[0].id), eq(conflicts.status, "open")));
    openConflictsCount = openConf.length;
  }

  // Top-5 knowledge hits for latest message
  const words = latestText
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 4);
  const knRows =
    words.length > 0
      ? await db
          .select()
          .from(knowledgeItems)
          .where(
            or(
              ...words.map((w) =>
                or(
                  ilike(knowledgeItems.title, `%${w}%`),
                  ilike(knowledgeItems.body, `%${w}%`)
                )
              )
            )
          )
          .limit(5)
      : [];

  const lines: string[] = [
    "## Current State",
    `- Request ID: ${req.id}`,
    `- Status: ${req.status}`,
    `- Classification: ${req.classification ?? "unclassified"} (confidence=${req.confidence ?? 0}, readiness=${req.readiness ?? 0})`,
    `- Missing facts: ${JSON.stringify(req.missingFacts ?? [])}`,
    `- Rolling summary: ${req.summary || "(none yet)"}`,
    `- Facts (${activeFacts.length}): ${
      activeFacts.length > 0
        ? activeFacts.map((f) => `${f.key}=${f.value} [${f.source}]`).join("; ")
        : "none"
    }`,
    `- Classification history: ${
      clsHist.length > 0
        ? clsHist.map((c) => `${c.type}(${c.confidence})[${c.trigger}]`).join(" <- ")
        : "none"
    }`,
    `- Evidence (${evRows.length}): ${
      evRows.length > 0
        ? evRows.map((e) => `${e.id}(${e.kind}): ${e.summary}`).join(" | ")
        : "none"
    }`,
    `- Hypotheses: ${
      hypRows.length > 0
        ? hypRows
            .map((h) => `${h.id}[${h.status}]: ${h.statement}`)
            .join(" | ")
        : "none"
    }`,
    `- Patch attempts: ${patchRows.length}/${config.maxFixAttempts} (latest test: ${lastTestSummary})`,
    `- PRD: ${
      prdRows[0]
        ? `${prdRows[0].id} v${prdRows[0].currentVersion} (${prdRows[0].status}), open_conflicts=${openConflictsCount}`
        : "none"
    }`,
    `- Pending approvals: ${pendingApprovals.length}`,
  ];

  if (knRows.length > 0) {
    lines.push("", "## Retrieved Knowledge");
    for (const k of knRows) {
      const statusTag = k.supersededBy ? ` [SUPERSEDED by ${k.supersededBy}]` : " [CURRENT]";
      lines.push(`- (${k.kind}${statusTag}) ${k.title}: ${k.body}`);
    }
  }

  if (fbRows.length > 0) {
    lines.push("", "## Lessons from Past Human Feedback");
    for (const f of fbRows) {
      lines.push(
        `- [${f.kind}] AI said "${f.aiValue}" -> Human corrected to "${f.humanValue}" (${f.reason})`
      );
    }
  }

  return lines.join("\n");
}

async function refreshSummary(requestId: string, recentMsgs: Array<{ authorType: string; content: string }>) {
  if (recentMsgs.length === 0) return;
  try {
    const transcript = recentMsgs
      .slice(-8)
      .map((m) => `${m.authorType}: ${m.content}`)
      .join("\n");
    const { text } = await generateText({
      model: getModel("fast"),
      system: "Summarize this support/product/engineering conversation in 2 concise sentences preserving all concrete facts, numbers, and decisions.",
      prompt: transcript,
    });
    if (text.trim()) {
      await db
        .update(requests)
        .set({ summary: text.trim(), updatedAt: new Date() })
        .where(eq(requests.id, requestId));
    }
  } catch {
    // Non-fatal: summary refresh is a cost/context optimization
  }
}

export async function runAgentTurn(params: {
  requestId: string;
  actingUser: SessionUser;
  trigger?: "message" | "followup" | "eval";
}): Promise<{ runId: string; status: string; assistantMessage?: string }> {
  const runId = newId("run");
  const trigger = params.trigger ?? "message";

  await db.insert(agentRuns).values({
    id: runId,
    requestId: params.requestId,
    trigger,
    status: "running",
  });

  let totalIn = 0;
  let totalOut = 0;
  let steps = 0;
  let askedUser = false;

  try {
    const msgRows = await db
      .select()
      .from(messages)
      .where(eq(messages.requestId, params.requestId))
      .orderBy(desc(messages.createdAt))
      .limit(12);
    const orderedMsgs = [...msgRows].reverse();
    const latestText =
      orderedMsgs[orderedMsgs.length - 1]?.content ?? "";

    const basePrompt = loadBaseSystemPrompt();
    const dynamicContext = await buildDynamicContext(params.requestId, latestText);
    const systemPrompt = `${basePrompt}\n\n${dynamicContext}`;

    const coreMessages: ModelMessage[] = orderedMsgs.map((m) => ({
      role: m.authorType === "user" ? "user" : "assistant",
      content: m.content,
    }));

    const tools = createAgentTools({
      requestId: params.requestId,
      runId,
      actingUser: params.actingUser,
      onAskUser: () => {
        askedUser = true;
      },
    });

    // Check failure injection: llm_error_once
    const injRows = await db
      .select()
      .from(failureInjections)
      .where(eq(failureInjections.key, "llm_error_once"))
      .limit(1);
    let injectOnce = Boolean(injRows[0]?.enabled);

    let finalText = "";
    let attempt = 0;
    const maxRetries = 2;

    while (true) {
      attempt++;
      try {
        if (injectOnce) {
          injectOnce = false;
          await db
            .update(failureInjections)
            .set({ enabled: false, updatedAt: new Date() })
            .where(eq(failureInjections.key, "llm_error_once"));
          throw new Error("Injected transient LLM 500 error");
        }

        const result = await generateText({
          model: getModel("main"),
          system: systemPrompt,
          messages: coreMessages,
          tools,
          stopWhen: stepCountIs(config.agentMaxSteps),
          onStepFinish: async (step) => {
            steps++;
            const stepIn = step.usage?.inputTokens ?? 0;
            const stepOut = step.usage?.outputTokens ?? 0;
            totalIn += stepIn;
            totalOut += stepOut;
            const stepCost = estimateCostUsd(stepIn, stepOut, "main");

            await db.insert(auditLog).values({
              id: newId("aud"),
              requestId: params.requestId,
              runId,
              actor: "agent",
              action: "llm_step",
              tool: null,
              input: { step: steps },
              output: {
                finishReason: step.finishReason,
                toolCalls: step.toolCalls?.map((tc) => tc.toolName) ?? [],
              },
              ok: true,
              tokensIn: stepIn,
              tokensOut: stepOut,
              costUsd: stepCost,
            });
          },
        });

        finalText = result.text;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "LLM call failed";
        await db.insert(auditLog).values({
          id: newId("aud"),
          requestId: params.requestId,
          runId,
          actor: "agent",
          action: "llm_retry",
          ok: false,
          error: msg,
        });
        if (attempt > maxRetries) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, attempt * 400));
      }
    }

    const budgetCheck = checkTokenBudget(totalIn + totalOut, config.agentTokenBudget);
    if (!budgetCheck.allowed) {
      await db
        .update(requests)
        .set({ status: "needs_human", updatedAt: new Date() })
        .where(eq(requests.id, params.requestId));

      await db
        .update(agentRuns)
        .set({
          status: "budget_exceeded",
          steps,
          tokensIn: totalIn,
          tokensOut: totalOut,
          costUsd: estimateCostUsd(totalIn, totalOut, "main"),
          endedAt: new Date(),
          error: budgetCheck.reason,
        })
        .where(eq(agentRuns.id, runId));

      return { runId, status: "budget_exceeded" };
    }

    if (!askedUser && finalText.trim().length > 0) {
      await db.insert(messages).values({
        id: newId("msg"),
        requestId: params.requestId,
        authorType: "agent",
        authorId: "agent",
        content: finalText.trim(),
      });
    }

    await db
      .update(agentRuns)
      .set({
        status: "done",
        steps,
        tokensIn: totalIn,
        tokensOut: totalOut,
        costUsd: estimateCostUsd(totalIn, totalOut, "main"),
        endedAt: new Date(),
      })
      .where(eq(agentRuns.id, runId));

    await refreshSummary(params.requestId, orderedMsgs);

    return {
      runId,
      status: "done",
      assistantMessage: finalText.trim() || undefined,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Unknown agent error";
    await db
      .update(agentRuns)
      .set({
        status: "failed",
        steps,
        tokensIn: totalIn,
        tokensOut: totalOut,
        costUsd: estimateCostUsd(totalIn, totalOut, "main"),
        endedAt: new Date(),
        error: errorMsg,
      })
      .where(eq(agentRuns.id, runId));

    await db.insert(messages).values({
      id: newId("msg"),
      requestId: params.requestId,
      authorType: "system",
      authorId: "system",
      content: `Agent run failed: ${errorMsg}. You can retry sending a message.`,
    });

    return { runId, status: "failed" };
  }
}
