import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  approvals,
  auditLog,
  messages,
  pullRequests,
  requests,
} from "@/lib/db/schema";
import { newId } from "@/lib/utils";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasRole(user, ["engineer"])) {
    return NextResponse.json(
      { error: "Forbidden: only engineer or admin can review PRs" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    action?: "merge" | "reject";
    note?: string;
  };
  if (body.action !== "merge" && body.action !== "reject") {
    return NextResponse.json(
      { error: "action must be 'merge' or 'reject'" },
      { status: 400 }
    );
  }

  const prRows = await db
    .select()
    .from(pullRequests)
    .where(eq(pullRequests.id, id))
    .limit(1);
  if (prRows.length === 0) {
    return NextResponse.json({ error: "PR not found" }, { status: 404 });
  }
  const pr = prRows[0];
  const now = new Date();
  const newStatus = body.action === "merge" ? "merged" : "rejected";

  await db
    .update(pullRequests)
    .set({
      status: newStatus,
      reviewerId: user.id,
      reviewedAt: now,
    })
    .where(eq(pullRequests.id, id));

  await db
    .update(approvals)
    .set({
      status: body.action === "merge" ? "approved" : "rejected",
      decidedBy: user.id,
      note: body.note ?? null,
      decidedAt: now,
    })
    .where(eq(approvals.refId, id));

  await db.insert(auditLog).values({
    id: newId("aud"),
    requestId: pr.requestId,
    actor: user.id,
    action: body.action === "merge" ? "pr_merged" : "pr_rejected",
    input: { prId: id, note: body.note },
    ok: true,
  });

  if (body.action === "merge") {
    await db
      .update(requests)
      .set({ status: "awaiting_validation", updatedAt: now })
      .where(eq(requests.id, pr.requestId));

    await db.insert(messages).values({
      id: newId("msg"),
      requestId: pr.requestId,
      authorType: "agent",
      authorId: "agent",
      content: `Engineer ${user.name} merged PR "${pr.title}". Please verify if the issue is resolved using the validation buttons below.`,
    });
  } else {
    await db
      .update(requests)
      .set({ status: "investigating", updatedAt: now })
      .where(eq(requests.id, pr.requestId));
  }

  return NextResponse.json({ ok: true, status: newStatus });
}
