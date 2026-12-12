import { redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { failureInjections } from "@/lib/db/schema";
import { NavBar } from "@/components/NavBar";
import { AdminPanel } from "./AdminPanel";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const failures = await db
    .select()
    .from(failureInjections)
    .orderBy(asc(failureInjections.key));

  return (
    <div className="min-h-screen bg-slate-50">
      <NavBar user={user} />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-semibold text-slate-900">Admin Console</h1>
        <p className="mt-1 text-sm text-slate-500">
          Failure injection controls and demo data management.
        </p>
        <div className="mt-6">
          <AdminPanel
            initialFailures={failures}
            isAdmin={user.role === "admin"}
          />
        </div>
      </main>
    </div>
  );
}
