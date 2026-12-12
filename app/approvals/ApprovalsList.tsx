"use client";

import { useState } from "react";
import Link from "next/link";

interface ApprovalItem {
  id: string;
  requestId: string | null;
  kind: string;
  refId: string;
  requestedRole: string;
  status: string;
  note: string | null;
}

export function ApprovalsList({
  initialApprovals,
  userRole,
}: {
  initialApprovals: ApprovalItem[];
  userRole: string;
}) {
  const [items, setItems] = useState<ApprovalItem[]>(initialApprovals);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, decision: "approved" | "rejected") {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/approvals/${id}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "Action failed");
      } else {
        setItems((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status: decision } : a))
        );
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No approvals in queue.
        </div>
      ) : (
        items.map((a) => {
          const canAct =
            a.status === "pending" &&
            (userRole === "admin" || userRole === a.requestedRole);
          return (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                    {a.kind}
                  </span>
                  <span className="font-medium text-slate-900">{a.refId}</span>
                  <span className="text-xs text-slate-500">
                    Requires: {a.requestedRole}
                  </span>
                </div>
                {a.note && (
                  <p className="mt-1 text-sm text-slate-600">{a.note}</p>
                )}
                {a.requestId && (
                  <Link
                    href={`/requests/${a.requestId}`}
                    className="mt-1 inline-block text-xs text-indigo-600 hover:underline"
                  >
                    View request {a.requestId} →
                  </Link>
                )}
              </div>

              <div className="flex items-center gap-2">
                {canAct ? (
                  <>
                    <button
                      onClick={() => decide(a.id, "approved")}
                      disabled={busy === a.id}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => decide(a.id, "rejected")}
                      disabled={busy === a.id}
                      className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </>
                ) : (
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                    {a.status}
                  </span>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
