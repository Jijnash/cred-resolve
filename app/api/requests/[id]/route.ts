import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  agentRuns,
  approvals,
  auditLog,
  classificationHistory,
  conflicts,
  decisions,
  escalations,
  evidence,
  facts,
  hypotheses,
  messages,
  patches,
  prds,
  prdVersions,
  pullRequests,
  requests,
  requirements,
  testRuns,
  tickets,
  users,
} from "@/lib/db/schema";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const reqRows = await db
    .select()
    .from(requests)
    .where(eq(requests.id, id))
    .limit(1);

  if (reqRows.length === 0) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }

  const [
    requesterRows,
    msgRows,
    factRows,
    clsRows,
    runRows,
    auditRows,
    evRows,
    hypRows,
    patchRows,
    prRows,
    escRows,
    prdRows,
    approvalRows,
    ticketRows,
  ] = await Promise.all([
    db.select().from(users).where(eq(users.id, reqRows[0].requesterId)).limit(1),
    db
      .select()
      .from(messages)
      .where(eq(messages.requestId, id))
      .orderBy(asc(messages.createdAt)),
    db
      .select()
      .from(facts)
      .where(and(eq(facts.requestId, id), isNull(facts.supersededBy)))
      .orderBy(asc(facts.createdAt)),
    db
      .select()
      .from(classificationHistory)
      .where(eq(classificationHistory.requestId, id))
      .orderBy(desc(classificationHistory.createdAt)),
    db
      .select()
      .from(agentRuns)
      .where(eq(agentRuns.requestId, id))
      .orderBy(desc(agentRuns.startedAt)),
    db
      .select()
      .from(auditLog)
      .where(eq(auditLog.requestId, id))
      .orderBy(asc(auditLog.createdAt)),
    db
      .select()
      .from(evidence)
      .where(eq(evidence.requestId, id))
      .orderBy(asc(evidence.createdAt)),
    db
      .select()
      .from(hypotheses)
      .where(eq(hypotheses.requestId, id))
      .orderBy(desc(hypotheses.createdAt)),
    db
      .select()
      .from(patches)
      .where(eq(patches.requestId, id))
      .orderBy(desc(patches.createdAt)),
    db
      .select()
      .from(pullRequests)
      .where(eq(pullRequests.requestId, id))
      .orderBy(desc(pullRequests.createdAt)),
    db
      .select()
      .from(escalations)
      .where(eq(escalations.requestId, id))
      .orderBy(desc(escalations.createdAt)),
    db.select().from(prds).where(eq(prds.requestId, id)).limit(1),
    db
      .select()
      .from(approvals)
      .where(eq(approvals.requestId, id))
      .orderBy(desc(approvals.createdAt)),
    db
      .select()
      .from(tickets)
      .where(eq(tickets.requestId, id))
      .orderBy(asc(tickets.createdAt)),
  ]);

  const testRunRows =
    patchRows.length > 0
      ? await db
          .select()
          .from(testRuns)
          .where(eq(testRuns.patchId, patchRows[0].id))
          .orderBy(desc(testRuns.createdAt))
      : [];

  let prdData: {
    prd: typeof prdRows[number];
    versions: Array<typeof prdVersions.$inferSelect>;
    requirements: Array<typeof requirements.$inferSelect>;
    conflicts: Array<typeof conflicts.$inferSelect>;
    decisions: Array<typeof decisions.$inferSelect>;
  } | null = null;

  if (prdRows[0]) {
    const prdId = prdRows[0].id;
    const [versions, reqs, confs, decs] = await Promise.all([
      db
        .select()
        .from(prdVersions)
        .where(eq(prdVersions.prdId, prdId))
        .orderBy(desc(prdVersions.version)),
      db
        .select()
        .from(requirements)
        .where(eq(requirements.prdId, prdId))
        .orderBy(asc(requirements.createdAt)),
      db
        .select()
        .from(conflicts)
        .where(eq(conflicts.prdId, prdId))
        .orderBy(desc(conflicts.createdAt)),
      db
        .select()
        .from(decisions)
        .where(eq(decisions.prdId, prdId))
        .orderBy(desc(decisions.createdAt)),
    ]);
    prdData = {
      prd: prdRows[0],
      versions,
      requirements: reqs,
      conflicts: confs,
      decisions: decs,
    };
  }

  return NextResponse.json({
    request: reqRows[0],
    requester: requesterRows[0] ?? null,
    messages: msgRows,
    facts: factRows,
    classificationHistory: clsRows,
    agentRuns: runRows,
    auditLog: auditRows,
    evidence: evRows,
    hypotheses: hypRows,
    patches: patchRows,
    testRuns: testRunRows,
    pullRequests: prRows,
    escalations: escRows,
    prd: prdData,
    approvals: approvalRows,
    tickets: ticketRows,
  });
}
