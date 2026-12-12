import { NextResponse } from "next/server";
import { getCurrentUser, hasRole } from "@/lib/auth";
import { seedDatabase } from "@/lib/db/seed";

export async function POST() {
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

  await seedDatabase();
  return NextResponse.json({ ok: true });
}
