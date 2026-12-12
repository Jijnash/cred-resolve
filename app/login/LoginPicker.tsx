"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface UserRow {
  id: string;
  name: string;
  role: string;
  department: string;
}

const ROLE_COLORS: Record<string, string> = {
  requester: "bg-blue-50 text-blue-700 border-blue-200",
  engineer: "bg-emerald-50 text-emerald-700 border-emerald-200",
  pm: "bg-purple-50 text-purple-700 border-purple-200",
  admin: "bg-amber-50 text-amber-700 border-amber-200",
};

export function LoginPicker({ users }: { users: UserRow[] }) {
  const router = useRouter();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function selectUser(userId: string) {
    setLoadingId(userId);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Login failed");
        setLoadingId(null);
        return;
      }
      router.push("/requests");
      router.refresh();
    } catch {
      setError("Network error while logging in");
      setLoadingId(null);
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {users.map((u) => (
        <button
          key={u.id}
          onClick={() => selectUser(u.id)}
          disabled={loadingId !== null}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50"
        >
          <div>
            <div className="font-medium text-slate-900">{u.name}</div>
            <div className="text-xs text-slate-500">{u.department}</div>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              ROLE_COLORS[u.role] || "bg-slate-100 text-slate-700"
            }`}
          >
            {loadingId === u.id ? "Signing in..." : u.role}
          </span>
        </button>
      ))}
    </div>
  );
}
