import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  auditLog,
  classificationHistory,
  feedback,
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
  if (!hasRole(user, ["engineer", "pm"])) {
    return NextResponse.json(
      { error: "Forbidden: engineer, pm, or admin required" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    classification?: string;
    reason?: string;
  };
  const valid = ["bug", "feature", "enhancement", "config_ops", "duplicate"];
  if (!body.classification || !valid.includes(body.classification)) {
    return NextResponse.json(
      { error: `classification must be one of ${valid.join(", ")}` },
      { status: 400 }
    );
  }
  if (!body.reason?.trim()) {
    return NextResponse.json(
      { error: "reason is required for override" },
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
  const prevClass = reqRows[0].classification ?? "unclassified";

  await db
    .update(requests)
    .set({
      classification: body.classification,
      updatedAt: new Date(),
    })
    .where(eq(requests.id, id));

  await db.insert(classificationHistory).values({
    id: newId("cls"),
    requestId: id,
    type: body.classification,
    confidence: 1,
    reasoning: body.reason.trim(),
    evidenceIds: [],
    trigger: "human_override",
    actor: user.id,
  });

  await db.insert(feedback).values({
    id: newId("fb"),
    requestId: id,
    kind: "classification",
    aiValue: prevClass,
    humanValue: body.classification,
    reason: body.reason.trim(),
    userId: user.id,
  });

  await db.insert(auditLog).values({
    id: newId("aud"),
    requestId: id,
    actor: user.id,
    action: "classification_override",
    input: { from: prevClass, to: body.classification, reason: body.reason.trim() },
    ok: true,
  });

  return NextResponse.json({ ok: true, classification: body.classification });
}
