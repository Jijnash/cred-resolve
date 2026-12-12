"use client";

import { useState } from "react";

interface FailureRow {
  key: string;
  enabled: boolean;
}

const FAILURE_DESCRIPTIONS: Record<string, string> = {
  llm_error_once: "Next LLM call throws 500; runner retries with backoff (2 tries).",
  tool_timeout_logs: "read_logs times out; agent must use other evidence sources.",
  db_slow: "query_sandbox_db exceeds statement timeout and returns error.",
  tests_always_fail: "Test runner reports CI infra failure; agent escalates as CI broken.",
  hidden_cause_paise: "Legacy NACH rows store paise (100x); needs data fix -> escalates.",
  bad_classification: "Forces first classification to 'feature' to demo human override.",
};

export function AdminPanel({
  initialFailures,
  isAdmin,
}: {
  initialFailures: FailureRow[];
  isAdmin: boolean;
}) {
  const [failures, setFailures] = useState<FailureRow[]>(initialFailures);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function toggleFailure(key: string, enabled: boolean) {
    setBusy(key);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/failures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, enabled }),
      });
      if (res.ok) {
        setFailures((prev) =>
          prev.map((f) => (f.key === key ? { ...f, enabled } : f))
        );
      } else {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMsg(b.error || "Failed to toggle");
      }
    } finally {
      setBusy(null);
    }
  }

  async function resetDemoData() {
    setBusy("reset");
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/reset", { method: "POST" });
      if (res.ok) {
        setStatusMsg("Demo data reset and re-seeded successfully.");
        setFailures((prev) => prev.map((f) => ({ ...f, enabled: false })));
      } else {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMsg(b.error || "Reset failed");
      }
    } finally {
      setBusy(null);
    }
  }

  async function runFollowups() {
    setBusy("followups");
    setStatusMsg(null);
    try {
      const res = await fetch("/api/followups/run", { method: "POST" });
      const b = (await res.json().catch(() => ({}))) as {
        remindersSent?: number;
        error?: string;
      };
      if (res.ok) {
        setStatusMsg(`Follow-up scan complete: ${b.remindersSent ?? 0} reminder(s) posted.`);
      } else {
        setStatusMsg(b.error || "Follow-up run failed");
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Read-only view. Switch to <strong>Admin</strong> on{" "}
          <code className="font-mono">/login</code> to toggle failures or reset demo data.
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
          {statusMsg}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Failure Injection Toggles
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Deliberately inject system failures to test recovery, retries, and escalation.
        </p>
        <div className="mt-4 divide-y divide-slate-100">
          {failures.map((f) => (
            <div key={f.key} className="flex items-center justify-between py-3">
              <div>
                <div className="font-mono text-sm font-medium text-slate-900">
                  {f.key}
                </div>
                <div className="text-xs text-slate-500">
                  {FAILURE_DESCRIPTIONS[f.key] || ""}
                </div>
              </div>
              <button
                onClick={() => toggleFailure(f.key, !f.enabled)}
                disabled={!isAdmin || busy === f.key}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  f.enabled
                    ? "bg-red-600 text-white hover:bg-red-700"
                    : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                }`}
              >
                {f.enabled ? "ON" : "OFF"}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Demo Environment Reset
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Truncates app and sandbox tables and restores all seeded users, knowledge, and sandbox rows.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            onClick={resetDemoData}
            disabled={!isAdmin || busy === "reset"}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy === "reset" ? "Resetting..." : "Reset Demo Data"}
          </button>
          <button
            onClick={runFollowups}
            disabled={!isAdmin || busy === "followups"}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {busy === "followups" ? "Running..." : "Run Follow-ups Scan"}
          </button>
        </div>
      </section>
    </div>
  );
}
