import crypto from "node:crypto";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { config } from "@/lib/config";

export type Role = "requester" | "engineer" | "pm" | "admin";

export interface SessionUser {
  id: string;
  name: string;
  role: Role;
  department: string;
}

export const SESSION_COOKIE_NAME = "ai_pe_session";

export function signSessionToken(userId: string): string {
  const sig = crypto
    .createHmac("sha256", config.sessionSecret)
    .update(userId)
    .digest("hex");
  return `${userId}.${sig}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const userId = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto
    .createHmac("sha256", config.sessionSecret)
    .update(userId)
    .digest("hex");
  if (sig.length !== expected.length) return null;
  const match = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  return match ? userId : null;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const userId = verifySessionToken(token);
  if (!userId) return null;
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (rows.length === 0) return null;
  return {
    id: rows[0].id,
    name: rows[0].name,
    role: rows[0].role as Role,
    department: rows[0].department,
  };
}

export function hasRole(user: SessionUser | null, allowed: Role[]): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return allowed.includes(user.role);
}
