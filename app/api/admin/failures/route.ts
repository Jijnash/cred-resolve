import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { failureInjections } from "@/lib/db/schema";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rows = await db
    .select()
    .from(failureInjections)
    .orderBy(asc(failureInjections.key));
  return NextResponse.json({ failures: rows });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasRole(user, ["admin"])) {
    return NextResponse.json(
      { error: "Forbidden: admin role required" },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    key?: string;
    enabled?: boolean;
  };
  if (!body.key || typeof body.enabled !== "boolean") {
    return NextResponse.json(
      { error: "key and boolean enabled are required" },
      { status: 400 }
    );
  }

  await db
    .update(failureInjections)
    .set({ enabled: body.enabled, updatedAt: new Date() })
    .where(eq(failureInjections.key, body.key));

  return NextResponse.json({ ok: true, key: body.key, enabled: body.enabled });
}
