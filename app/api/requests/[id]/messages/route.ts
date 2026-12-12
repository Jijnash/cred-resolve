import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { messages, requests } from "@/lib/db/schema";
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
  const reqRows = await db
    .select()
    .from(requests)
    .where(eq(requests.id, id))
    .limit(1);

  if (reqRows.length === 0) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as { content?: string };
  const content = body.content?.trim();
  if (!content) {
    return NextResponse.json(
      { error: "content is required" },
      { status: 400 }
    );
  }

  await db.insert(messages).values({
    id: newId("msg"),
    requestId: id,
    authorType: "user",
    authorId: user.id,
    content,
  });

  const run = await runAgentTurn({
    requestId: id,
    actingUser: user,
    trigger: "message",
  });

  return NextResponse.json({ ok: true, run });
}
