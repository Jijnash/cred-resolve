import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { LoginPicker } from "./LoginPicker";
import { BootstrapButton } from "./BootstrapButton";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  let allUsers: Array<typeof users.$inferSelect> = [];
  let dbError: string | null = null;
  try {
    allUsers = await db.select().from(users);
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          AI Product &amp; Engineering Agent
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Select a demo user to sign in (sets a signed httpOnly session cookie).
        </p>

        <div className="mt-5">
          {dbError ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              Database error: {dbError}
            </div>
          ) : allUsers.length === 0 ? (
            <BootstrapButton />
          ) : (
            <LoginPicker users={allUsers} />
          )}
        </div>
      </div>
    </main>
  );
}
