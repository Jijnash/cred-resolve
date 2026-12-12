import { redirect } from "next/navigation";
import { desc } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { approvals } from "@/lib/db/schema";
import { NavBar } from "@/components/NavBar";
import { ApprovalsList } from "./ApprovalsList";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const allApprovals = await db
    .select()
    .from(approvals)
    .orderBy(desc(approvals.createdAt));

  return (
    <div className="min-h-screen bg-slate-50">
      <NavBar user={user} />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-semibold text-slate-900">Approvals Inbox</h1>
        <p className="mt-1 text-sm text-slate-500">
          Human-in-the-loop gates for PRDs, sandbox PRs, and configuration changes.
        </p>
        <div className="mt-6">
          <ApprovalsList initialApprovals={allApprovals} userRole={user.role} />
        </div>
      </main>
    </div>
  );
}
