import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { LoginPicker } from "./LoginPicker";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const allUsers = await db.select().from(users);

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
          {allUsers.length === 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              No users found. Run <code className="font-mono">npm run seed</code> first.
            </div>
          ) : (
            <LoginPicker users={allUsers} />
          )}
        </div>
      </div>
    </main>
  );
}
