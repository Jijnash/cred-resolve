import { NextResponse } from "next/server";
import { and, eq, lte } from "drizzle-orm";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { approvals, followUps, messages, tickets } from "@/lib/db/schema";
import { newId } from "@/lib/utils";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasRole(user, ["admin"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let sentCount = 0;

  // 1. Due scheduled follow-ups
  const dueFollowUps = await db
    .select()
    .from(followUps)
    .where(
      and(eq(followUps.status, "pending"), lte(followUps.dueAt, new Date()))
    );

  for (const f of dueFollowUps) {
    await db.insert(messages).values({
      id: newId("msg"),
      requestId: f.requestId,
      authorType: "agent",
      authorId: "agent",
      content: `[Follow-up reminder for ${f.targetUserId}] ${f.message}`,
    });
    await db
      .update(followUps)
      .set({ status: "sent" })
      .where(eq(followUps.id, f.id));
    sentCount++;
  }

  // 2. Pending approvals reminder
  const pendingAprs = await db
    .select()
    .from(approvals)
    .where(eq(approvals.status, "pending"));
  for (const apr of pendingAprs) {
    if (apr.requestId) {
      await db.insert(messages).values({
        id: newId("msg"),
        requestId: apr.requestId,
        authorType: "agent",
        authorId: "agent",
        content: `[Follow-up] Pending ${apr.kind} approval (${apr.refId}) awaiting ${apr.requestedRole} review.`,
      });
      sentCount++;
    }
  }

  // 3. Blocked tickets reminder
  const blockedTickets = await db
    .select()
    .from(tickets)
    .where(eq(tickets.status, "blocked"));
  for (const t of blockedTickets) {
    await db.insert(messages).values({
      id: newId("msg"),
      requestId: t.requestId,
      authorType: "agent",
      authorId: "agent",
      content: `[Follow-up] Ticket "${t.title}" is blocked${t.blockerReason ? `: ${t.blockerReason}` : ""}.`,
    });
    sentCount++;
  }

  return NextResponse.json({ ok: true, remindersSent: sentCount });
}
