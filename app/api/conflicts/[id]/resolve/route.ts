import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  auditLog,
  conflicts,
  decisions,
  messages,
  prds,
  prdVersions,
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
  if (!hasRole(user, ["pm"])) {
    return NextResponse.json(
      { error: "Forbidden: only PM or admin can resolve requirement conflicts" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    choice?: "keep_a" | "keep_b" | "merged";
    decisionText?: string;
  };
  if (
    body.choice !== "keep_a" &&
    body.choice !== "keep_b" &&
    body.choice !== "merged"
  ) {
    return NextResponse.json(
      { error: "choice must be keep_a, keep_b, or merged" },
      { status: 400 }
    );
  }
  if (!body.decisionText?.trim()) {
    return NextResponse.json(
      { error: "decisionText is required" },
      { status: 400 }
    );
  }

  const confRows = await db
    .select()
    .from(conflicts)
    .where(eq(conflicts.id, id))
    .limit(1);
  if (confRows.length === 0) {
    return NextResponse.json({ error: "Conflict not found" }, { status: 404 });
  }
  const conf = confRows[0];

  const decId = newId("dec");
  await db.insert(decisions).values({
    id: decId,
    prdId: conf.prdId,
    conflictId: conf.id,
    text: body.decisionText.trim(),
    decidedBy: user.id,
  });

  await db
    .update(conflicts)
    .set({ status: "resolved", decisionId: decId })
    .where(eq(conflicts.id, id));

  if (body.choice === "keep_a") {
    await db
      .update(requirements)
      .set({ status: "agreed" })
      .where(eq(requirements.id, conf.requirementAId));
    await db
      .update(requirements)
      .set({ status: "superseded", supersededBy: decId })
      .where(eq(requirements.id, conf.requirementBId));
  } else if (body.choice === "keep_b") {
    await db
      .update(requirements)
      .set({ status: "superseded", supersededBy: decId })
      .where(eq(requirements.id, conf.requirementAId));
    await db
      .update(requirements)
      .set({ status: "agreed" })
      .where(eq(requirements.id, conf.requirementBId));
  } else {
    // Merged decision supersedes both and creates a new agreed requirement
    await db
      .update(requirements)
      .set({ status: "superseded", supersededBy: decId })
      .where(eq(requirements.id, conf.requirementAId));
    await db
      .update(requirements)
      .set({ status: "superseded", supersededBy: decId })
      .where(eq(requirements.id, conf.requirementBId));

    await db.insert(requirements).values({
      id: newId("reqm"),
      prdId: conf.prdId,
      text: body.decisionText.trim(),
      stakeholderId: user.id,
      status: "agreed",
      rationale: `Merged resolution (${decId})`,
    });
  }

  // Create new immutable PRD version recording the decision
  const prdRows = await db
    .select()
    .from(prds)
    .where(eq(prds.id, conf.prdId))
    .limit(1);
  if (prdRows[0]) {
    const latestVer = await db
      .select()
      .from(prdVersions)
      .where(eq(prdVersions.prdId, conf.prdId))
      .orderBy(desc(prdVersions.version))
      .limit(1);
    const nextVersion = prdRows[0].currentVersion + 1;
    await db.insert(prdVersions).values({
      id: newId("prdv"),
      prdId: conf.prdId,
      version: nextVersion,
      sections: (latestVer[0]?.sections as Record<string, unknown>) ?? {},
      changeNote: `Conflict ${conf.id} resolved by ${user.name}: ${body.decisionText.trim()}`,
      createdBy: user.id,
    });
    await db
      .update(prds)
      .set({ currentVersion: nextVersion, updatedAt: new Date() })
      .where(eq(prds.id, conf.prdId));

    await db.insert(messages).values({
      id: newId("msg"),
      requestId: prdRows[0].requestId,
      authorType: "system",
      authorId: user.id,
      content: `PM ${user.name} resolved requirement conflict (${body.choice}): ${body.decisionText.trim()}`,
    });

    await db.insert(auditLog).values({
      id: newId("aud"),
      requestId: prdRows[0].requestId,
      actor: user.id,
      action: "conflict_resolved",
      input: { conflictId: id, choice: body.choice, decisionId: decId },
      ok: true,
    });
  }

  return NextResponse.json({ ok: true, decisionId: decId });
}
