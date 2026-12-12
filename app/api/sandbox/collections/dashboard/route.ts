import { NextRequest, NextResponse } from "next/server";
import { callSandboxEndpoint } from "@/lib/sandbox/api";

export async function GET(req: NextRequest) {
  const nowIso = req.nextUrl.searchParams.get("nowIso") ?? undefined;
  const res = await callSandboxEndpoint("/api/sandbox/collections/dashboard", {
    ...(nowIso ? { nowIso } : {}),
  });
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
