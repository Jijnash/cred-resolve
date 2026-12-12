"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function BootstrapButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleBootstrap() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bootstrap", { method: "POST" });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        setError(b.error || "Bootstrap failed");
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setError("Network error");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
      <p>No users found in database.</p>
      {error && <p className="text-xs text-red-700">{error}</p>}
      <button
        onClick={handleBootstrap}
        disabled={busy}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {busy ? "Seeding database..." : "Initialize Demo Data"}
      </button>
    </div>
  );
}
