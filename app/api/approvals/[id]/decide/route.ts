import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getCurrentUser, hasRole, type Role } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  approvals,
  auditLog,
  messages,
  prds,
  prdVersions,
  pullRequests,
  requests,
  requirements,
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

  const { id } = await context.params;
  const aprRows = await db
    .select()
    .from(approvals)
    .where(eq(approvals.id, id))
    .limit(1);
  if (aprRows.length === 0) {
    return NextResponse.json({ error: "Approval not found" }, { status: 404 });
  }
  const apr = aprRows[0];

  if (!hasRole(user, [apr.requestedRole as Role])) {
    return NextResponse.json(
      { error: `Forbidden: requires role '${apr.requestedRole}' or admin` },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    decision?: "approved" | "rejected";
    note?: string;
  };
  if (body.decision !== "approved" && body.decision !== "rejected") {
    return NextResponse.json(
      { error: "decision must be 'approved' or 'rejected'" },
      { status: 400 }
    );
  }

  const now = new Date();
  await db
    .update(approvals)
    .set({
      status: body.decision,
      decidedBy: user.id,
      note: body.note ?? apr.note,
      decidedAt: now,
    })
    .where(eq(approvals.id, id));

  if (apr.kind === "prd") {
    const verRows = await db
      .select()
      .from(prdVersions)
      .where(eq(prdVersions.id, apr.refId))
      .limit(1);
    if (verRows[0]) {
      const prdId = verRows[0].prdId;
      await db
        .update(prds)
        .set({ status: body.decision, updatedAt: now })
        .where(eq(prds.id, prdId));

      if (body.decision === "approved") {
        // Lock proposed requirements as agreed
        await db
          .update(requirements)
          .set({ status: "agreed" })
          .where(
            and(
              eq(requirements.prdId, prdId),
              eq(requirements.status, "proposed")
            )
          );
      }
    }
    if (apr.requestId) {
      await db
        .update(requests)
        .set({
          status: body.decision === "approved" ? "approved" : "defining",
          updatedAt: now,
        })
        .where(eq(requests.id, apr.requestId));
    }
  } else if (apr.kind === "pr") {
    await db
      .update(pullRequests)
      .set({
        status: body.decision === "approved" ? "merged" : "rejected",
        reviewerId: user.id,
        reviewedAt: now,
      })
      .where(eq(pullRequests.id, apr.refId));
    if (apr.requestId) {
      await db
        .update(requests)
        .set({
          status:
            body.decision === "approved"
              ? "awaiting_validation"
              : "investigating",
          updatedAt: now,
        })
        .where(eq(requests.id, apr.requestId));
    }
  } else if (apr.kind === "config_change" && apr.requestId) {
    await db
      .update(requests)
      .set({
        status:
          body.decision === "approved" ? "awaiting_validation" : "classified",
        updatedAt: now,
      })
      .where(eq(requests.id, apr.requestId));
  }

  if (apr.requestId) {
    await db.insert(messages).values({
      id: newId("msg"),
      requestId: apr.requestId,
      authorType: "system",
      authorId: user.id,
      content: `${user.name} (${user.role}) ${body.decision} ${apr.kind} approval (${apr.refId}).${
        body.note ? ` Note: ${body.note}` : ""
      }`,
    });

    await db.insert(auditLog).values({
      id: newId("aud"),
      requestId: apr.requestId,
      actor: user.id,
      action: `approval_${body.decision}`,
      input: { approvalId: id, kind: apr.kind, refId: apr.refId },
      ok: true,
    });
  }

  return NextResponse.json({ ok: true, decision: body.decision });
}
