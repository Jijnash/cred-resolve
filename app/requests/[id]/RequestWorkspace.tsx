"use client";

import { useState } from "react";
import type { SessionUser } from "@/lib/auth";

export interface RequestDetailData {
  request: {
    id: string;
    title: string;
    status: string;
    classification: string | null;
    confidence: number | null;
    readiness: number | null;
    missingFacts: string[] | null;
    summary: string | null;
    duplicateOf: string | null;
    recurring: boolean | null;
    createdAt: string | Date;
  };
  requester: { id: string; name: string; role: string; department: string } | null;
  messages: Array<{
    id: string;
    authorType: string;
    authorId: string | null;
    content: string;
    questions: string[] | null;
    createdAt: string | Date;
  }>;
  facts: Array<{
    id: string;
    key: string;
    value: string;
    source: string;
    confidence: number | null;
  }>;
  classificationHistory: Array<{
    id: string;
    type: string;
    confidence: number;
    reasoning: string;
    trigger: string;
    actor: string;
    createdAt: string | Date;
  }>;
  agentRuns: Array<{
    id: string;
    trigger: string;
    status: string;
    steps: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    error: string | null;
  }>;
  auditLog: Array<{
    id: string;
    runId: string | null;
    actor: string;
    action: string;
    tool: string | null;
    input: unknown;
    output: unknown;
    ok: boolean;
    error: string | null;
    latencyMs: number | null;
    tokensIn: number | null;
    tokensOut: number | null;
    costUsd: number | null;
    createdAt: string | Date;
  }>;
  evidence?: Array<{
    id: string;
    kind: string;
    summary: string;
    rawRef: unknown;
  }>;
  hypotheses?: Array<{
    id: string;
    statement: string;
    evidenceIds: string[] | null;
    confidence: number | null;
    status: string;
    rejectionReason: string | null;
  }>;
  patches?: Array<{
    id: string;
    attemptNo: number;
    path: string;
    diff: string;
    rationale: string;
  }>;
  testRuns?: Array<{
    id: string;
    patchId: string;
    passed: number;
    failed: number;
    results: Array<{ name: string; ok: boolean; error?: string }> | null;
    durationMs: number | null;
  }>;
  pullRequests?: Array<{
    id: string;
    patchId: string;
    title: string;
    body: string;
    status: string;
  }>;
  escalations?: Array<{
    id: string;
    ownerRole: string;
    packet: unknown;
  }>;
  prd?: {
    prd: { id: string; title: string; status: string; currentVersion: number };
    versions: Array<{
      id: string;
      version: number;
      sections: Record<string, unknown>;
      changeNote: string | null;
      createdBy: string;
    }>;
    requirements: Array<{
      id: string;
      text: string;
      stakeholderId: string;
      status: string;
      rationale: string | null;
      supersededBy: string | null;
    }>;
    conflicts: Array<{
      id: string;
      requirementAId: string;
      requirementBId: string;
      explanation: string;
      questionForDecider: string | null;
      status: string;
      decisionId: string | null;
    }>;
    decisions: Array<{
      id: string;
      text: string;
      decidedBy: string;
    }>;
  } | null;
  approvals?: Array<{
    id: string;
    kind: string;
    refId: string;
    requestedRole: string;
    status: string;
    note: string | null;
  }>;
  tickets?: Array<{
    id: string;
    title: string;
    description: string;
    acceptanceCriteria: string | null;
    status: string;
    blockedBy: string | null;
    blockerReason: string | null;
  }>;
}

type TabKey = "overview" | "investigation" | "prd" | "tickets" | "trace";

export function RequestWorkspace({
  initialData,
  currentUser,
}: {
  initialData: RequestDetailData;
  currentUser: SessionUser;
}) {
  const [data, setData] = useState<RequestDetailData>(initialData);
  const [tab, setTab] = useState<TabKey>("overview");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prBusy, setPrBusy] = useState<string | null>(null);
  const [overrideClass, setOverrideClass] = useState(
    initialData.request.classification || "bug"
  );
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideBusy, setOverrideBusy] = useState(false);
  const [selectedPrdVersion, setSelectedPrdVersion] = useState<number | null>(
    null
  );
  const [conflictText, setConflictText] = useState("");
  const [conflictBusy, setConflictBusy] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [ticketBusy, setTicketBusy] = useState<string | null>(null);

  async function submitValidation(fixed: boolean) {
    setValidating(true);
    setError(null);
    try {
      const res = await fetch(`/api/requests/${data.request.id}/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixed, comment: input.trim() || undefined }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "Validation failed");
      } else {
        setInput("");
        await refresh();
      }
    } finally {
      setValidating(false);
    }
  }

  async function updateTicketStatus(
    ticketId: string,
    status: "todo" | "in_progress" | "blocked" | "done"
  ) {
    setTicketBusy(ticketId);
    setError(null);
    try {
      const res = await fetch(`/api/tickets/${ticketId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "Failed to update ticket");
      } else {
        await refresh();
      }
    } finally {
      setTicketBusy(null);
    }
  }

  async function resolveConflict(
    conflictId: string,
    choice: "keep_a" | "keep_b" | "merged"
  ) {
    if (!conflictText.trim()) return;
    setConflictBusy(conflictId);
    setError(null);
    try {
      const res = await fetch(`/api/conflicts/${conflictId}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice, decisionText: conflictText }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "Failed to resolve conflict");
      } else {
        setConflictText("");
        await refresh();
      }
    } finally {
      setConflictBusy(null);
    }
  }

  async function submitOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideReason.trim()) return;
    setOverrideBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/requests/${data.request.id}/classification`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classification: overrideClass,
            reason: overrideReason,
          }),
        }
      );
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "Override failed");
      } else {
        setOverrideReason("");
        await refresh();
      }
    } finally {
      setOverrideBusy(false);
    }
  }

  async function retryAgent() {
    setSending(true);
    setError(null);
    try {
      await fetch(`/api/requests/${data.request.id}/retry`, { method: "POST" });
      await refresh();
    } finally {
      setSending(false);
    }
  }

  async function reviewPr(prId: string, action: "merge" | "reject") {
    setPrBusy(prId);
    try {
      const res = await fetch(`/api/pull-requests/${prId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "PR review failed");
      } else {
        await refresh();
      }
    } finally {
      setPrBusy(null);
    }
  }

  async function refresh() {
    const res = await fetch(`/api/requests/${data.request.id}`);
    if (res.ok) {
      const json = (await res.json()) as RequestDetailData;
      setData(json);
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/requests/${data.request.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: input }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error || "Failed to send message");
      } else {
        setInput("");
        await refresh();
      }
    } catch {
      setError("Network error while sending message");
    } finally {
      setSending(false);
    }
  }

  const totalTokensIn = data.agentRuns.reduce((s, r) => s + r.tokensIn, 0);
  const totalTokensOut = data.agentRuns.reduce((s, r) => s + r.tokensOut, 0);
  const totalCost = data.agentRuns.reduce((s, r) => s + r.costUsd, 0);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {data.request.title}
          </h1>
          <p className="text-xs text-slate-500">
            {data.request.id} · Requester: {data.requester?.name || "Unknown"} ·
            Viewing as {currentUser.name} ({currentUser.role})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-medium text-slate-800">
            Status: {data.request.status}
          </span>
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            Class: {data.request.classification || "unclassified"}
            {data.request.confidence
              ? ` (${Math.round(data.request.confidence * 100)}%)`
              : ""}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Chat */}
        <section className="flex h-[72vh] flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-800">
            Conversation
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {data.messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-lg px-3.5 py-2.5 text-sm ${
                  m.authorType === "user"
                    ? "ml-8 bg-slate-900 text-white"
                    : m.authorType === "system"
                      ? "border border-amber-200 bg-amber-50 text-amber-900"
                      : "mr-8 border border-slate-200 bg-slate-50 text-slate-800"
                }`}
              >
                <div className="mb-1 text-[11px] opacity-70">
                  {m.authorType === "user"
                    ? data.requester?.name || "User"
                    : m.authorType === "system"
                      ? "System"
                      : "AI Agent"}
                </div>
                <div className="whitespace-pre-wrap">{m.content}</div>
                {m.questions && m.questions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.questions.map((q, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setInput((prev) =>
                            prev ? `${prev}\n${q} ` : `Re: "${q}" — `
                          )
                        }
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-left text-xs text-slate-700 hover:bg-slate-100"
                      >
                        Reply to Q{idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={sendMessage} className="border-t border-slate-200 p-3">
            {data.request.status === "awaiting_validation" && (
              <div className="mb-2 flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs">
                <span className="font-medium text-indigo-900">
                  Did this resolve your issue?
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => submitValidation(true)}
                    disabled={validating}
                    className="rounded bg-emerald-700 px-2.5 py-1 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    Yes, fixed
                  </button>
                  <button
                    type="button"
                    onClick={() => submitValidation(false)}
                    disabled={validating}
                    className="rounded border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Still broken
                  </button>
                </div>
              </div>
            )}
            {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Reply with details, answer questions, or provide feedback..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
                disabled={sending}
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="self-end rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {sending ? "..." : "Send"}
              </button>
            </div>
          </form>
        </section>

        {/* Right: Tabs */}
        <section className="flex h-[72vh] flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex border-b border-slate-200 px-3">
            {(
              [
                ["overview", "Overview"],
                ["investigation", "Investigation"],
                ["prd", "PRD"],
                ["tickets", "Tickets"],
                ["trace", `Trace (${data.auditLog.length})`],
              ] as Array<[TabKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`border-b-2 px-3 py-3 text-sm font-medium transition ${
                  tab === key
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 text-sm">
            {tab === "overview" && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-semibold text-slate-900">Summary</h2>
                  <p className="mt-1 text-slate-600">
                    {data.request.summary || "No summary generated yet."}
                  </p>
                </div>

                <div>
                  <h2 className="font-semibold text-slate-900">
                    Collected Facts ({data.facts.length})
                  </h2>
                  {data.facts.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">No facts recorded yet.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {data.facts.map((f) => (
                        <div key={f.id} className="flex items-start justify-between gap-3 px-3 py-2">
                          <div>
                            <span className="font-mono text-xs font-semibold text-slate-700">
                              {f.key}
                            </span>
                            <div className="text-slate-800">{f.value}</div>
                          </div>
                          <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                            {f.source}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="font-semibold text-slate-900">Missing Facts</h2>
                  {data.request.missingFacts && data.request.missingFacts.length > 0 ? (
                    <ul className="mt-1 list-disc pl-5 text-slate-600">
                      {data.request.missingFacts.map((mf, i) => (
                        <li key={i}>{mf}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs text-slate-500">None listed.</p>
                  )}
                </div>

                <div>
                  <h2 className="font-semibold text-slate-900">
                    Classification History
                  </h2>
                  {data.classificationHistory.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">Not classified yet.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {data.classificationHistory.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">
                              {c.type} ({Math.round(c.confidence * 100)}%)
                            </span>
                            <span className="text-slate-500">
                              {c.trigger} · {c.actor}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{c.reasoning}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {(currentUser.role === "engineer" ||
                  currentUser.role === "pm" ||
                  currentUser.role === "admin") && (
                  <form
                    onSubmit={submitOverride}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                  >
                    <h3 className="text-xs font-semibold text-slate-800">
                      Human Classification Override (recorded as feedback)
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <select
                        value={overrideClass}
                        onChange={(e) => setOverrideClass(e.target.value)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="bug">bug</option>
                        <option value="feature">feature</option>
                        <option value="enhancement">enhancement</option>
                        <option value="config_ops">config_ops</option>
                        <option value="duplicate">duplicate</option>
                      </select>
                      <input
                        type="text"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Reason for override..."
                        className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={overrideBusy || !overrideReason.trim()}
                        className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Override
                      </button>
                    </div>
                  </form>
                )}

                {data.agentRuns.some((r) => r.status === "failed") && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                    <span className="font-medium text-amber-900">
                      A previous agent run failed.
                    </span>{" "}
                    <button
                      type="button"
                      onClick={retryAgent}
                      disabled={sending}
                      className="ml-2 rounded bg-amber-800 px-2.5 py-1 font-medium text-white hover:bg-amber-900"
                    >
                      Retry Agent Run
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === "investigation" && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-semibold text-slate-900">
                    Evidence ({data.evidence?.length ?? 0})
                  </h2>
                  {!data.evidence?.length ? (
                    <p className="mt-1 text-xs text-slate-500">No evidence recorded yet.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {data.evidence.map((ev) => (
                        <div key={ev.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                          <span className="font-mono font-semibold text-indigo-700">{ev.id}</span>{" "}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{ev.kind}</span>
                          <p className="mt-1 text-slate-800">{ev.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="font-semibold text-slate-900">
                    Hypotheses ({data.hypotheses?.length ?? 0})
                  </h2>
                  {!data.hypotheses?.length ? (
                    <p className="mt-1 text-xs text-slate-500">No hypotheses yet.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {data.hypotheses.map((h) => (
                        <div
                          key={h.id}
                          className={`rounded-lg border p-2.5 text-xs ${
                            h.status === "rejected"
                              ? "border-red-200 bg-red-50"
                              : "border-slate-200 bg-slate-50"
                          }`}
                        >
                          <div className="flex justify-between">
                            <span className="font-mono font-semibold">{h.id}</span>
                            <span className="font-medium uppercase">{h.status}</span>
                          </div>
                          <p className="mt-1 text-slate-800">{h.statement}</p>
                          {h.rejectionReason && (
                            <p className="mt-1 text-red-700">Rejected: {h.rejectionReason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="font-semibold text-slate-900">
                    Patches &amp; Test Runs ({data.patches?.length ?? 0})
                  </h2>
                  {!data.patches?.length ? (
                    <p className="mt-1 text-xs text-slate-500">No patches proposed yet.</p>
                  ) : (
                    <div className="mt-2 space-y-3">
                      {data.patches.map((p) => (
                        <div key={p.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                          <div className="flex justify-between font-medium">
                            <span>Attempt #{p.attemptNo} · {p.path}</span>
                            <span className="font-mono text-slate-500">{p.id}</span>
                          </div>
                          <p className="mt-1 text-slate-600">{p.rationale}</p>
                          <pre className="mt-2 max-h-48 overflow-auto rounded bg-slate-900 p-2 text-[11px] text-slate-100">
                            {p.diff}
                          </pre>
                        </div>
                      ))}
                      {data.testRuns?.map((tr) => (
                        <div
                          key={tr.id}
                          className={`rounded-lg border p-2.5 text-xs ${
                            tr.failed === 0
                              ? "border-emerald-200 bg-emerald-50"
                              : "border-red-200 bg-red-50"
                          }`}
                        >
                          <div className="font-semibold">
                            Test Run {tr.id}: {tr.passed} passed, {tr.failed} failed ({tr.durationMs ?? 0}ms)
                          </div>
                          <ul className="mt-1 space-y-0.5">
                            {tr.results?.map((r, i) => (
                              <li key={i} className={r.ok ? "text-emerald-800" : "text-red-800"}>
                                {r.ok ? "PASS" : "FAIL"}: {r.name}
                                {r.error ? ` — ${r.error}` : ""}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {data.pullRequests && data.pullRequests.length > 0 && (
                  <div>
                    <h2 className="font-semibold text-slate-900">Pull Requests</h2>
                    <div className="mt-2 space-y-2">
                      {data.pullRequests.map((pr) => (
                        <div key={pr.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">{pr.title}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium">
                              {pr.status}
                            </span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-slate-600">{pr.body}</p>
                          {pr.status === "open" &&
                            (currentUser.role === "engineer" || currentUser.role === "admin") && (
                              <div className="mt-3 flex gap-2">
                                <button
                                  onClick={() => reviewPr(pr.id, "merge")}
                                  disabled={prBusy === pr.id}
                                  className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                                >
                                  Approve &amp; Merge PR
                                </button>
                                <button
                                  onClick={() => reviewPr(pr.id, "reject")}
                                  disabled={prBusy === pr.id}
                                  className="rounded border border-red-300 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                >
                                  Reject PR
                                </button>
                              </div>
                            )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {data.escalations && data.escalations.length > 0 && (
                  <div>
                    <h2 className="font-semibold text-red-800">Escalations</h2>
                    {data.escalations.map((esc) => (
                      <pre
                        key={esc.id}
                        className="mt-2 overflow-auto rounded-lg border border-red-200 bg-red-50 p-3 text-[11px] text-red-900"
                      >
                        Owner: {esc.ownerRole}
                        {"\n"}
                        {JSON.stringify(esc.packet, null, 2)}
                      </pre>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "prd" && (
              <div className="space-y-5">
                {!data.prd ? (
                  <p className="text-slate-500">No PRD created for this request yet.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900">
                          {data.prd.prd.title}
                        </h2>
                        <p className="text-xs text-slate-500">
                          Status: {data.prd.prd.status} · Latest v{data.prd.prd.currentVersion}
                        </p>
                      </div>
                      <select
                        value={selectedPrdVersion ?? data.prd.prd.currentVersion}
                        onChange={(e) => setSelectedPrdVersion(Number(e.target.value))}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {data.prd.versions.map((v) => (
                          <option key={v.id} value={v.version}>
                            v{v.version} — {v.changeNote || v.createdBy}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Open Conflicts */}
                    {data.prd.conflicts.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="font-semibold text-slate-900">
                          Requirement Conflicts ({data.prd.conflicts.length})
                        </h3>
                        {data.prd.conflicts.map((c) => {
                          const reqA = data.prd?.requirements.find(
                            (r) => r.id === c.requirementAId
                          );
                          const reqB = data.prd?.requirements.find(
                            (r) => r.id === c.requirementBId
                          );
                          return (
                            <div
                              key={c.id}
                              className={`rounded-lg border p-3 text-xs ${
                                c.status === "open"
                                  ? "border-amber-300 bg-amber-50"
                                  : "border-slate-200 bg-slate-50"
                              }`}
                            >
                              <div className="flex justify-between font-semibold">
                                <span>Conflict {c.id}</span>
                                <span className="uppercase">{c.status}</span>
                              </div>
                              <p className="mt-1 text-slate-700">{c.explanation}</p>
                              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="rounded border border-slate-200 bg-white p-2">
                                  <div className="font-semibold text-slate-600">Option A ({reqA?.status})</div>
                                  <div className="mt-0.5 text-slate-800">{reqA?.text}</div>
                                </div>
                                <div className="rounded border border-slate-200 bg-white p-2">
                                  <div className="font-semibold text-slate-600">Option B ({reqB?.status})</div>
                                  <div className="mt-0.5 text-slate-800">{reqB?.text}</div>
                                </div>
                              </div>
                              {c.status === "open" &&
                                (currentUser.role === "pm" || currentUser.role === "admin") && (
                                  <div className="mt-3 space-y-2">
                                    <input
                                      type="text"
                                      value={conflictText}
                                      onChange={(e) => setConflictText(e.target.value)}
                                      placeholder="PM decision rationale or merged requirement..."
                                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                    />
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        onClick={() => resolveConflict(c.id, "keep_a")}
                                        disabled={conflictBusy === c.id || !conflictText.trim()}
                                        className="rounded bg-slate-800 px-2.5 py-1 text-white disabled:opacity-50"
                                      >
                                        Keep A
                                      </button>
                                      <button
                                        onClick={() => resolveConflict(c.id, "keep_b")}
                                        disabled={conflictBusy === c.id || !conflictText.trim()}
                                        className="rounded bg-slate-800 px-2.5 py-1 text-white disabled:opacity-50"
                                      >
                                        Keep B
                                      </button>
                                      <button
                                        onClick={() => resolveConflict(c.id, "merged")}
                                        disabled={conflictBusy === c.id || !conflictText.trim()}
                                        className="rounded bg-indigo-700 px-2.5 py-1 text-white disabled:opacity-50"
                                      >
                                        Save Merged Decision
                                      </button>
                                    </div>
                                  </div>
                                )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Requirements */}
                    <div>
                      <h3 className="font-semibold text-slate-900">
                        Requirements ({data.prd.requirements.length})
                      </h3>
                      <div className="mt-2 space-y-1.5">
                        {data.prd.requirements.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-start justify-between gap-2 rounded border border-slate-200 p-2 text-xs"
                          >
                            <div>
                              <div className="text-slate-900">{r.text}</div>
                              <div className="text-[11px] text-slate-500">
                                Stakeholder: {r.stakeholderId}
                                {r.supersededBy ? ` · Superseded by ${r.supersededBy}` : ""}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                              {r.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Sections */}
                    {(() => {
                      const activeVer =
                        data.prd?.versions.find(
                          (v) =>
                            v.version ===
                            (selectedPrdVersion ?? data.prd?.prd.currentVersion)
                        ) ?? data.prd?.versions[0];
                      if (!activeVer) return null;
                      return (
                        <div className="space-y-3">
                          <h3 className="font-semibold text-slate-900">
                            PRD Sections (v{activeVer.version})
                          </h3>
                          {Object.entries(activeVer.sections).map(([key, val]) => (
                            <div key={key} className="rounded-lg border border-slate-200 p-3 text-xs">
                              <div className="font-mono font-semibold text-slate-700">
                                {key}
                              </div>
                              <div className="mt-1 whitespace-pre-wrap text-slate-800">
                                {typeof val === "string"
                                  ? val || "(empty)"
                                  : JSON.stringify(val, null, 2)}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            )}

            {tab === "tickets" && (
              <div className="space-y-3">
                <h2 className="font-semibold text-slate-900">
                  Engineering Tickets ({data.tickets?.length ?? 0})
                </h2>
                {!data.tickets?.length ? (
                  <p className="text-xs text-slate-500">No tickets created yet.</p>
                ) : (
                  <div className="space-y-2">
                    {data.tickets.map((t) => (
                      <div key={t.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900">{t.title}</div>
                            <p className="mt-1 text-slate-600">{t.description}</p>
                            {t.acceptanceCriteria && (
                              <p className="mt-1 text-slate-500">
                                AC: {t.acceptanceCriteria}
                              </p>
                            )}
                            {t.blockerReason && (
                              <p className="mt-1 text-red-700">
                                Blocked: {t.blockerReason}
                              </p>
                            )}
                          </div>
                          {currentUser.role === "engineer" ||
                          currentUser.role === "pm" ||
                          currentUser.role === "admin" ? (
                            <select
                              value={t.status}
                              disabled={ticketBusy === t.id}
                              onChange={(e) =>
                                updateTicketStatus(
                                  t.id,
                                  e.target.value as "todo" | "in_progress" | "blocked" | "done"
                                )
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="todo">todo</option>
                              <option value="in_progress">in_progress</option>
                              <option value="blocked">blocked</option>
                              <option value="done">done</option>
                            </select>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium">
                              {t.status}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "trace" && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div>
                    <div className="text-slate-500">Agent Runs</div>
                    <div className="font-semibold text-slate-900">
                      {data.agentRuns.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Tokens (in / out)</div>
                    <div className="font-semibold text-slate-900">
                      {totalTokensIn.toLocaleString()} / {totalTokensOut.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Est. Cost</div>
                    <div className="font-semibold text-slate-900">
                      ${totalCost.toFixed(5)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {data.auditLog.map((a) => (
                    <div
                      key={a.id}
                      className={`rounded-lg border p-2.5 text-xs ${
                        a.ok
                          ? "border-slate-200 bg-white"
                          : "border-red-200 bg-red-50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-slate-800">
                          {a.tool || a.action}
                        </span>
                        <span className="text-slate-500">
                          {a.ok ? "ok" : "error"} · {a.latencyMs ?? 0}ms
                          {a.tokensIn ? ` · ${a.tokensIn}+${a.tokensOut} tok` : ""}
                        </span>
                      </div>
                      {a.error && (
                        <div className="mt-1 text-red-700">{a.error}</div>
                      )}
                      {a.input != null && (
                        <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-1.5 text-[11px] text-slate-700">
                          in: {JSON.stringify(a.input)}
                        </pre>
                      )}
                      {a.output != null && (
                        <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-1.5 text-[11px] text-slate-700">
                          out: {JSON.stringify(a.output)}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
