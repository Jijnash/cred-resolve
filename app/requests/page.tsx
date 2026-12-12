import { redirect } from "next/navigation";
import { desc } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { requests } from "@/lib/db/schema";
import { NavBar } from "@/components/NavBar";

export const dynamic = "force-dynamic";

export default async function RequestsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const allRequests = await db
    .select()
    .from(requests)
    .orderBy(desc(requests.createdAt));

  return (
    <div className="min-h-screen bg-slate-50">
      <NavBar user={user} />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Requests</h1>
            <p className="text-sm text-slate-500">
              Signed in as {user.name} ({user.role})
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-slate-200 bg-white">
          {allRequests.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No requests yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {allRequests.map((r) => (
                <li key={r.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="font-medium text-slate-900">{r.title}</div>
                    <div className="text-xs text-slate-500">
                      ID: {r.id} · Status: {r.status} · Class: {r.classification || "unclassified"}
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {r.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}
