import { NextRequest, NextResponse } from "next/server";
import { callSandboxEndpoint } from "@/lib/sandbox/api";

export async function GET(req: NextRequest) {
  const nowIso = req.nextUrl.searchParams.get("nowIso") ?? undefined;
  const team = req.nextUrl.searchParams.get("team") ?? undefined;
  const res = await callSandboxEndpoint("/api/sandbox/dialer/check", {
    ...(nowIso ? { nowIso } : {}),
    ...(team ? { team } : {}),
  });
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
