import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { loadSandboxModuleInVm } from "../lib/sandbox/runtime";

describe("dialer calling window sandbox", () => {
  const defaultCfg = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), "sandbox/dialer-service/config/calling_window.json"),
      "utf8"
    )
  );
  const teamsCfg = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), "sandbox/dialer-service/config/teams.json"),
      "utf8"
    )
  );

  const mod = loadSandboxModuleInVm(
    "sandbox/dialer-service/src/callingWindow.js"
  ) as {
    canPlaceCall: (
      nowIso: string,
      cfg: Record<string, unknown>
    ) => { allowed: boolean; reason: string | null; policy_ref: string | null };
  };

  it("allows calls at 18:30 IST and blocks calls at 19:15 IST under CP-12", () => {
    // 18:30 IST = 13:00Z
    const ok = mod.canPlaceCall("2026-12-13T13:00:00.000Z", defaultCfg);
    expect(ok.allowed).toBe(true);

    // 19:15 IST = 13:45Z
    const blocked = mod.canPlaceCall("2026-12-13T13:45:00.000Z", defaultCfg);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("OUTSIDE_CALLING_WINDOW");
    expect(blocked.policy_ref).toBe("CP-12");
  });

  it("blocks Team B at 17:15 IST due to misconfigured override", () => {
    const teamBCfg = { ...defaultCfg, ...teamsCfg["Team B"] };
    // 17:15 IST = 11:45Z
    const blocked = mod.canPlaceCall("2026-12-13T11:45:00.000Z", teamBCfg);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("OUTSIDE_CALLING_WINDOW");
  });
});
