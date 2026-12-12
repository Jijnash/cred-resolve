import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { messages, requests, users } from "@/lib/db/schema";
import { newId } from "@/lib/utils";
import { runAgentTurn } from "@/lib/agent/runner";

export const maxDuration = 60;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rows = await db
    .select({
      id: requests.id,
      title: requests.title,
      requesterId: requests.requesterId,
      requesterName: users.name,
      status: requests.status,
      classification: requests.classification,
      confidence: requests.confidence,
      readiness: requests.readiness,
      recurring: requests.recurring,
      createdAt: requests.createdAt,
      updatedAt: requests.updatedAt,
    })
    .from(requests)
    .leftJoin(users, eq(requests.requesterId, users.id))
    .orderBy(desc(requests.createdAt));

  return NextResponse.json({ requests: rows });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    message?: string;
  };
  const initialMessage = body.message?.trim();
  if (!initialMessage) {
    return NextResponse.json(
      { error: "message is required" },
      { status: 400 }
    );
  }

  const title =
    body.title?.trim() ||
    initialMessage.slice(0, 80) + (initialMessage.length > 80 ? "..." : "");
  const requestId = newId("req");

  await db.insert(requests).values({
    id: requestId,
    title,
    requesterId: user.id,
    status: "new",
  });

  await db.insert(messages).values({
    id: newId("msg"),
    requestId,
    authorType: "user",
    authorId: user.id,
    content: initialMessage,
  });

  const runResult = await runAgentTurn({
    requestId,
    actingUser: user,
    trigger: "message",
  });

  return NextResponse.json(
    { requestId, run: runResult },
    { status: 201 }
  );
}
