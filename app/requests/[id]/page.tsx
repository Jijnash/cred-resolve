import { notFound, redirect } from "next/navigation";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  agentRuns,
  auditLog,
  classificationHistory,
  escalations,
  evidence,
  facts,
  hypotheses,
  messages,
  patches,
  pullRequests,
  requests,
  testRuns,
  users,
} from "@/lib/db/schema";
import { NavBar } from "@/components/NavBar";
import { RequestWorkspace, type RequestDetailData } from "./RequestWorkspace";

export const dynamic = "force-dynamic";

export default async function RequestDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { id } = await params;
  const reqRows = await db
    .select()
    .from(requests)
    .where(eq(requests.id, id))
    .limit(1);

  if (reqRows.length === 0) {
    notFound();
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
  ]);

  const testRunRows =
    patchRows.length > 0
      ? await db
          .select()
          .from(testRuns)
          .where(eq(testRuns.patchId, patchRows[0].id))
          .orderBy(desc(testRuns.createdAt))
      : [];

  const initialData: RequestDetailData = {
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
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <NavBar user={user} />
      <RequestWorkspace initialData={initialData} currentUser={user} />
    </div>
  );
}
