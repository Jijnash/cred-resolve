import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { seedDatabase } from "@/lib/db/seed";

/**
 * One-time bootstrap endpoint: only allowed when app.users is completely empty.
 * Useful after applying docs/supabase_schema.sql in environments where local
 * port 5432/6543 is blocked by a firewall.
 */
export async function POST() {
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length > 0) {
    return NextResponse.json(
      { error: "Database is already seeded. Use /admin as Admin to reset." },
      { status: 409 }
    );
  }

  await seedDatabase();
  return NextResponse.json({ ok: true });
}
