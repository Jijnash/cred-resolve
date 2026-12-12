import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { requests } from "@/lib/db/schema";
import { runAgentTurn } from "@/lib/agent/runner";

export const maxDuration = 60;

export async function POST(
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

  const run = await runAgentTurn({
    requestId: id,
    actingUser: user,
    trigger: "message",
  });

  return NextResponse.json({ ok: true, run });
}
