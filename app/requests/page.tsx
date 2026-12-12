import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { requests, users } from "@/lib/db/schema";
import { NavBar } from "@/components/NavBar";
import { NewRequestForm } from "./NewRequestForm";

export const dynamic = "force-dynamic";

export default async function RequestsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const allRequests = await db
    .select({
      id: requests.id,
      title: requests.title,
      status: requests.status,
      classification: requests.classification,
      confidence: requests.confidence,
      recurring: requests.recurring,
      requesterName: users.name,
      createdAt: requests.createdAt,
    })
    .from(requests)
    .leftJoin(users, eq(requests.requesterId, users.id))
    .orderBy(desc(requests.createdAt));

  return (
    <div className="min-h-screen bg-slate-50">
      <NavBar user={user} />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Requests</h1>
            <p className="text-sm text-slate-500">
              Submit an issue or requirement in natural language; the agent triages, investigates, and tracks it to closure.
            </p>
          </div>
          <NewRequestForm />
        </div>

        <div className="mt-6 rounded-xl border border-slate-200 bg-white">
          {allRequests.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No requests yet. Click &ldquo;+ New Request&rdquo; to start.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {allRequests.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/requests/${r.id}`}
                    className="flex items-center justify-between px-4 py-3.5 transition hover:bg-slate-50"
                  >
                    <div className="min-w-0 pr-4">
                      <div className="truncate font-medium text-slate-900">
                        {r.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {r.id} · By {r.requesterName || "Unknown"} · Class:{" "}
                        <span className="font-medium text-slate-700">
                          {r.classification || "unclassified"}
                        </span>
                        {r.confidence ? ` (${Math.round(r.confidence * 100)}%)` : ""}
                        {r.recurring ? " · Recurring" : ""}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                      {r.status}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}
