/**
 * Why this file exists:
 * Implements the allowlisted sandbox API endpoints in-process so both HTTP routes
 * (/api/sandbox/*) and the agent's call_sandbox_api tool share identical behavior.
 */
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { failureInjections, sandboxPayments } from "@/lib/db/schema";
import {
  getMergedPatchOverlays,
  loadSandboxModuleInVm,
  readSandboxFile,
} from "./runtime";

export const ALLOWED_SANDBOX_ENDPOINTS = [
  "/api/sandbox/collections/dashboard",
  "/api/sandbox/collections/finance",
  "/api/sandbox/dialer/check",
] as const;

export async function callSandboxEndpoint(
  endpoint: string,
  params: Record<string, string> = {}
): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  if (
    !ALLOWED_SANDBOX_ENDPOINTS.includes(
      endpoint as (typeof ALLOWED_SANDBOX_ENDPOINTS)[number]
    )
  ) {
    return {
      ok: false,
      error: `Endpoint '${endpoint}' is not in allowlist: ${ALLOWED_SANDBOX_ENDPOINTS.join(", ")}`,
    };
  }

  const nowIso = params.nowIso || new Date().toISOString();

  if (
    endpoint === "/api/sandbox/collections/dashboard" ||
    endpoint === "/api/sandbox/collections/finance"
  ) {
    const rows = await db
      .select()
      .from(sandboxPayments)
      .orderBy(desc(sandboxPayments.paidAt));

    const paiseInj = await db
      .select()
      .from(failureInjections)
      .where(eq(failureInjections.key, "hidden_cause_paise"))
      .limit(1);
    const injectPaise = Boolean(paiseInj[0]?.enabled);

    const payments = rows.map((r) => ({
      id: r.id,
      account_id: r.accountId,
      agent_id: r.agentId,
      // If hidden_cause_paise is enabled, legacy NACH rows store paise (100x)
      amount_inr:
        injectPaise && r.channel === "NACH" ? r.amountInr * 100 : r.amountInr,
      status: r.status,
      channel: r.channel,
      paid_at: r.paidAt.toISOString(),
    }));

    const overlays = await getMergedPatchOverlays();

    if (endpoint === "/api/sandbox/collections/dashboard") {
      const mod = loadSandboxModuleInVm(
        "sandbox/collections-service/src/dashboard.js",
        overlays
      ) as {
        getDailyCollectionSummary: (p: unknown[], n: string) => unknown;
      };
      return {
        ok: true,
        data: {
          endpoint,
          nowIso,
          summary: mod.getDailyCollectionSummary(payments, nowIso),
        },
      };
    } else {
      const mod = loadSandboxModuleInVm(
        "sandbox/collections-service/src/financeReport.js",
        overlays
      ) as {
        getFinanceDailySummary: (p: unknown[], n: string) => unknown;
      };
      return {
        ok: true,
        data: {
          endpoint,
          nowIso,
          summary: mod.getFinanceDailySummary(payments, nowIso),
        },
      };
    }
  }

  if (endpoint === "/api/sandbox/dialer/check") {
    const team = params.team || "Team A";
    const defaultCfg = JSON.parse(
      await readSandboxFile("sandbox/dialer-service/config/calling_window.json")
    ) as Record<string, unknown>;
    const teamsCfg = JSON.parse(
      await readSandboxFile("sandbox/dialer-service/config/teams.json")
    ) as Record<string, Record<string, unknown>>;

    const teamOverride = teamsCfg[team] || {};
    const effectiveCfg = teamOverride.uses_default
      ? defaultCfg
      : { ...defaultCfg, ...teamOverride };

    const overlays = await getMergedPatchOverlays();
    const mod = loadSandboxModuleInVm(
      "sandbox/dialer-service/src/callingWindow.js",
      overlays
    ) as {
      canPlaceCall: (n: string, cfg: unknown) => unknown;
    };

    return {
      ok: true,
      data: {
        endpoint,
        team,
        nowIso,
        result: mod.canPlaceCall(nowIso, effectiveCfg),
      },
    };
  }

  return { ok: false, error: "Unhandled endpoint" };
}
