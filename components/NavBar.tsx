"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

interface NavUser {
  id: string;
  name: string;
  role: string;
  department: string;
}

export function NavBar({ user }: { user: NavUser }) {
  const router = useRouter();

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-6">
          <Link href="/requests" className="text-base font-semibold text-slate-900">
            AI P&amp;E Agent
          </Link>
          <nav className="flex items-center gap-4 text-sm text-slate-600">
            <Link href="/requests" className="hover:text-slate-900">
              Requests
            </Link>
            <Link href="/approvals" className="hover:text-slate-900">
              Approvals
            </Link>
            <Link href="/evals" className="hover:text-slate-900">
              Evals
            </Link>
            <Link href="/admin" className="hover:text-slate-900">
              Admin
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
            {user.name} · {user.role} ({user.department})
          </span>
          <button
            onClick={handleLogout}
            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Switch User
          </button>
        </div>
      </div>
    </header>
  );
}
