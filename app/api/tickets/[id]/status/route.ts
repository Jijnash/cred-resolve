import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { auditLog, ticketEvents, tickets } from "@/lib/db/schema";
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
    status?: "todo" | "in_progress" | "blocked" | "done";
    blockerReason?: string;
    note?: string;
  };
  const valid = ["todo", "in_progress", "blocked", "done"];
  if (!body.status || !valid.includes(body.status)) {
    return NextResponse.json(
      { error: `status must be one of ${valid.join(", ")}` },
      { status: 400 }
    );
  }

  const rows = await db
    .select()
    .from(tickets)
    .where(eq(tickets.id, id))
    .limit(1);
  if (rows.length === 0) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }
  const ticket = rows[0];

  await db
    .update(tickets)
    .set({
      status: body.status,
      blockerReason:
        body.status === "blocked" ? body.blockerReason ?? "Blocked" : null,
    })
    .where(eq(tickets.id, id));

  await db.insert(ticketEvents).values({
    id: newId("tev"),
    ticketId: id,
    fromStatus: ticket.status,
    toStatus: body.status,
    actor: user.id,
    note: body.note ?? body.blockerReason ?? "",
  });

  await db.insert(auditLog).values({
    id: newId("aud"),
    requestId: ticket.requestId,
    actor: user.id,
    action: "ticket_status_changed",
    input: { ticketId: id, from: ticket.status, to: body.status },
    ok: true,
  });

  return NextResponse.json({ ok: true, status: body.status });
}
