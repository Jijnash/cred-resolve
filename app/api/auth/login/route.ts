import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { userId?: string };
  if (!body.userId) {
    return NextResponse.json({ error: "userId is required" }, { status: 400 });
  }

  const found = await db
    .select()
    .from(users)
    .where(eq(users.id, body.userId))
    .limit(1);

  if (found.length === 0) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const token = signSessionToken(found[0].id);
  const res = NextResponse.json({ user: found[0] });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
