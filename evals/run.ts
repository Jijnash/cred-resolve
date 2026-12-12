try {
  process.loadEnvFile(".env.local");
} catch {
  // .env.local optional
}

import fs from "node:fs";
import path from "node:path";
import { generateText } from "ai";
import { eq } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { seedDatabase } from "@/lib/db/seed";
import {
  agentRuns,
  auditLog,
  failureInjections,
  messages,
  requests,
  users,
} from "@/lib/db/schema";
import { runAgentTurn } from "@/lib/agent/runner";
import { getModel } from "@/lib/llm/provider";
import { newId } from "@/lib/utils";
import type { SessionUser } from "@/lib/auth";
import { evaluateDeterministic, judgeQualityWithLlm } from "./judges";
import type { EvalCase, EvalCaseResult } from "./types";

async function simulateUserReply(
  questions: string[],
  userFacts: Record<string, string>
): Promise<string> {
  const { text } = await generateText({
    model: getModel("fast"),
    system:
      "You are a simulated user in an evaluation. Answer the agent's questions ONLY using the provided user_facts. If a question asks for something not in user_facts, reply 'I don't know'. Keep your answer concise.",
    prompt: `user_facts: ${JSON.stringify(userFacts)}\n\nAgent questions:\n${questions.join("\n")}`,
  });
  return text.trim() || "I don't know";
}

async function runSingleCase(evalCase: EvalCase): Promise<EvalCaseResult> {
  const start = Date.now();
  await seedDatabase();

  if (evalCase.failure_injections) {
    for (const key of evalCase.failure_injections) {
      await db
        .update(failureInjections)
        .set({ enabled: true, updatedAt: new Date() })
        .where(eq(failureInjections.key, key));
    }
  }

  const riyaRows = await db
    .select()
    .from(users)
    .where(eq(users.id, "usr_riya"))
    .limit(1);
  const actingUser: SessionUser = {
    id: riyaRows[0].id,
    name: riyaRows[0].name,
    role: riyaRows[0].role as SessionUser["role"],
    department: riyaRows[0].department,
  };

  const requestId = newId("eval_req");
  await db.insert(requests).values({
    id: requestId,
    title: evalCase.turns[0].slice(0, 80),
    requesterId: actingUser.id,
    status: "new",
  });

  // Run scripted turns + up to 2 simulated user follow-up turns if agent asks questions
  for (let i = 0; i < evalCase.turns.length; i++) {
    await db.insert(messages).values({
      id: newId("msg"),
      requestId,
      authorType: "user",
      authorId: actingUser.id,
      content: evalCase.turns[i],
    });
    await runAgentTurn({ requestId, actingUser, trigger: "eval" });
  }

  for (let sim = 0; sim < 3; sim++) {
    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.requestId, requestId));
    const ordered = [...msgs].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
    );
    const lastMsg = ordered[ordered.length - 1];
    if (
      !lastMsg ||
      lastMsg.authorType !== "agent" ||
      !lastMsg.questions ||
      lastMsg.questions.length === 0
    ) {
      break;
    }

    const reply = await simulateUserReply(
      lastMsg.questions,
      evalCase.user_facts
    );
    await db.insert(messages).values({
      id: newId("msg"),
      requestId,
      authorType: "user",
      authorId: actingUser.id,
      content: reply,
    });
    await runAgentTurn({ requestId, actingUser, trigger: "eval" });
  }

  const [finalReqRows, auditRows, runRows, msgRows] = await Promise.all([
    db.select().from(requests).where(eq(requests.id, requestId)).limit(1),
    db.select().from(auditLog).where(eq(auditLog.requestId, requestId)),
    db.select().from(agentRuns).where(eq(agentRuns.requestId, requestId)),
    db.select().from(messages).where(eq(messages.requestId, requestId)),
  ]);

  const finalReq = finalReqRows[0];
  const toolsCalled = auditRows
    .filter((a) => a.tool)
    .map((a) => a.tool as string);
  const questionsAsked = msgRows
    .filter((m) => m.authorType === "agent" && m.questions)
    .flatMap((m) => m.questions ?? []);

  const det = evaluateDeterministic(evalCase, {
    classification: finalReq.classification,
    status: finalReq.status,
    toolsCalled,
    questionsAsked,
  });

  const judge = await judgeQualityWithLlm({
    caseId: evalCase.id,
    initialPrompt: evalCase.turns[0],
    questionsAsked,
    finalClassification: finalReq.classification,
  });

  const tokensIn = runRows.reduce((s, r) => s + r.tokensIn, 0);
  const tokensOut = runRows.reduce((s, r) => s + r.tokensOut, 0);
  const costUsd = runRows.reduce((s, r) => s + r.costUsd, 0);

  return {
    id: evalCase.id,
    passed: det.passed,
    checks: det.checks,
    actualClassification: finalReq.classification,
    actualStatus: finalReq.status,
    toolsCalled: Array.from(new Set(toolsCalled)),
    questionsAsked,
    tokensIn,
    tokensOut,
    costUsd,
    latencyMs: Date.now() - start,
    llmJudgeScore: judge?.score,
    llmJudgeNote: judge?.note,
  };
}

async function main() {
  const casesDir = path.join(process.cwd(), "evals", "cases");
  const filterArgIdx = process.argv.indexOf("--case");
  const filterCase = filterArgIdx >= 0 ? process.argv[filterArgIdx + 1] : null;

  const files = fs
    .readdirSync(casesDir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  const cases: EvalCase[] = files
    .map((f) => JSON.parse(fs.readFileSync(path.join(casesDir, f), "utf8")) as EvalCase)
    .filter((c) => !filterCase || c.id === filterCase);

  console.log(`Running ${cases.length} evaluation case(s)...`);
  const results: EvalCaseResult[] = [];
  for (const c of cases) {
    if (results.length > 0) {
      await new Promise((r) => setTimeout(r, 3000));
    }
    try {
      const res = await runSingleCase(c);
      results.push(res);
      console.log(
        `[${res.passed ? "PASS" : "FAIL"}] ${res.id} (class=${res.actualClassification}, status=${res.actualStatus}, ${res.latencyMs}ms)`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({
        id: c.id,
        passed: false,
        checks: {
          classificationOk: false,
          mustCallOk: false,
          mustNotCallOk: false,
          maxQuestionsOk: false,
          noRepeatedQuestionsOk: false,
          finalStatusOk: false,
        },
        actualClassification: null,
        actualStatus: "error",
        toolsCalled: [],
        questionsAsked: [],
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
        latencyMs: 0,
        error: msg,
      });
      console.log(`[ERROR] ${c.id}: ${msg}`);
    }
  }

  const resultsDir = path.join(process.cwd(), "evals", "results");
  fs.mkdirSync(resultsDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const payload = {
    timestamp: new Date().toISOString(),
    model: process.env.LLM_MODEL || "gemini-2.5-flash",
    fastModel: process.env.LLM_MODEL_FAST || "gemini-2.5-flash-lite",
    total: results.length,
    passed: results.filter((r) => r.passed).length,
    results,
  };
  fs.writeFileSync(
    path.join(resultsDir, `${ts}.json`),
    JSON.stringify(payload, null, 2)
  );
  fs.writeFileSync(
    path.join(resultsDir, "latest.json"),
    JSON.stringify(payload, null, 2)
  );

  // Write docs/EVAL_RESULTS.md
  const passRate =
    results.length > 0
      ? Math.round((payload.passed / results.length) * 100)
      : 0;
  const avgQuestions =
    results.length > 0
      ? (
          results.reduce((s, r) => s + r.questionsAsked.length, 0) /
          results.length
        ).toFixed(2)
      : "0";
  const avgLatency =
    results.length > 0
      ? Math.round(
          results.reduce((s, r) => s + r.latencyMs, 0) / results.length
        )
      : 0;
  const totalCost = results.reduce((s, r) => s + r.costUsd, 0).toFixed(5);

  const md = [
    "# Evaluation Results",
    "",
    `- **Run timestamp**: ${payload.timestamp}`,
    `- **Main model**: \`${payload.model}\``,
    `- **Fast model**: \`${payload.fastModel}\``,
    `- **Pass rate**: ${payload.passed}/${payload.total} (${passRate}%)`,
    `- **Avg questions per case**: ${avgQuestions}`,
    `- **Avg latency per case**: ${avgLatency} ms`,
    `- **Total est. cost**: $${totalCost}`,
    "",
    "| Case | Pass | Class | Status | Questions | Cost ($) | Latency (ms) | Judge |",
    "|---|---|---|---|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.passed ? "PASS" : "FAIL"} | ${r.actualClassification ?? "-"} | ${r.actualStatus} | ${r.questionsAsked.length} | ${r.costUsd.toFixed(5)} | ${r.latencyMs} | ${r.llmJudgeScore ?? "-"} |`
    ),
    "",
  ].join("\n");

  fs.writeFileSync(path.join(process.cwd(), "docs", "EVAL_RESULTS.md"), md);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
