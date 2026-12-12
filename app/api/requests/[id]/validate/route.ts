import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  auditLog,
  knowledgeItems,
  messages,
  requests,
} from "@/lib/db/schema";
import { newId } from "@/lib/utils";
import { runAgentTurn } from "@/lib/agent/runner";

export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    fixed?: boolean;
    comment?: string;
  };
  if (typeof body.fixed !== "boolean") {
    return NextResponse.json(
      { error: "boolean 'fixed' is required" },
      { status: 400 }
    );
  }

  const reqRows = await db
    .select()
    .from(requests)
    .where(eq(requests.id, id))
    .limit(1);
  if (reqRows.length === 0) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }
  const requestRow = reqRows[0];

  if (body.fixed) {
    await db
      .update(requests)
      .set({ status: "resolved", updatedAt: new Date() })
      .where(eq(requests.id, id));

    await db.insert(messages).values({
      id: newId("msg"),
      requestId: id,
      authorType: "user",
      authorId: user.id,
      content: body.comment?.trim()
        ? `Confirmed fixed: ${body.comment.trim()}`
        : "Confirmed fixed.",
    });

    // Write resolved request back into knowledge_items
    await db.insert(knowledgeItems).values({
      id: newId("kn"),
      kind: requestRow.classification === "bug" ? "resolved_bug" : "prd",
      title: `Resolved: ${requestRow.title}`,
      body: requestRow.summary || requestRow.title,
      source: `requests/${id}`,
    });

    await db.insert(auditLog).values({
      id: newId("aud"),
      requestId: id,
      actor: user.id,
      action: "requester_validated_fixed",
      ok: true,
    });

    return NextResponse.json({ ok: true, status: "resolved" });
  } else {
    await db
      .update(requests)
      .set({ status: "reopened", updatedAt: new Date() })
      .where(eq(requests.id, id));

    const reopenMsg = body.comment?.trim()
      ? `Still broken: ${body.comment.trim()}`
      : "Still broken. The issue is not resolved.";

    await db.insert(messages).values({
      id: newId("msg"),
      requestId: id,
      authorType: "user",
      authorId: user.id,
      content: reopenMsg,
    });

    await db.insert(auditLog).values({
      id: newId("aud"),
      requestId: id,
      actor: user.id,
      action: "requester_rejected_reopened",
      input: { comment: body.comment },
      ok: true,
    });

    const run = await runAgentTurn({
      requestId: id,
      actingUser: user,
      trigger: "message",
    });

    return NextResponse.json({ ok: true, status: "reopened", run });
  }
}
