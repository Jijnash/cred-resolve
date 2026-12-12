import { describe, expect, it } from "vitest";
import {
  loadSandboxModuleInVm,
  validateSandboxSql,
} from "../lib/sandbox/runtime";

describe("sandbox runtime and tests", () => {
  it("unpatched dashboard.js fails the fixed test suite in node:vm", () => {
    const mod = loadSandboxModuleInVm(
      "sandbox/collections-service/tests/dashboard.test.js"
    ) as { tests: Array<{ name: string; fn: () => void }> };

    let failed = 0;
    for (const t of mod.tests) {
      try {
        t.fn();
      } catch {
        failed++;
      }
    }
    expect(failed).toBeGreaterThan(0);
  });

  it("patched dashboard.js passes all 5 tests in node:vm", () => {
    const fixedCode = `
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      function getDailyCollectionSummary(payments, nowIso) {
        const now = new Date(nowIso);
        const istNow = new Date(now.getTime() + IST_OFFSET_MS);
        const startUtcMs = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0) - IST_OFFSET_MS;
        const start = new Date(startUtcMs);
        const end = new Date(startUtcMs + 24 * 60 * 60 * 1000);
        const today = payments.filter(p => {
          const d = new Date(p.paid_at);
          return d >= start && d < end && p.status === 'SUCCESS';
        });
        const collected = today.reduce((sum, p) => sum + p.amount_inr, 0);
        return { collected, count: today.length };
      }
      module.exports = { getDailyCollectionSummary };
    `;

    const mod = loadSandboxModuleInVm(
      "sandbox/collections-service/tests/dashboard.test.js",
      {
        "sandbox/collections-service/src/dashboard.js": fixedCode,
      }
    ) as { tests: Array<{ name: string; fn: () => void }> };

    let passed = 0;
    for (const t of mod.tests) {
      t.fn();
      passed++;
    }
    expect(passed).toBe(5);
  });

  it("validates sandbox SQL strictly", () => {
    expect(validateSandboxSql("SELECT * FROM payments LIMIT 10").valid).toBe(true);
    expect(validateSandboxSql("DROP TABLE payments").valid).toBe(false);
    expect(validateSandboxSql("SELECT * FROM app.users").valid).toBe(false);
    expect(validateSandboxSql("SELECT 1; DELETE FROM payments").valid).toBe(false);
    expect(validateSandboxSql("INSERT INTO payments VALUES (1)").valid).toBe(false);
  });
});
