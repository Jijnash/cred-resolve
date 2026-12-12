import { describe, expect, it } from "vitest";
import {
  checkStatusTransition,
  checkBugInvestigationFacts,
  checkPatchPath,
  checkFixAttempts,
  checkPrCreation,
  checkPrdApprovalRequest,
  checkCreateTickets,
  checkRequirementMutation,
  checkResolveAllowed,
  checkTokenBudget,
} from "../lib/agent/policy";

describe("agent policy guardrails", () => {
  it("rule 1: validates status transitions", () => {
    expect(checkStatusTransition("new", "gathering").allowed).toBe(true);
    expect(checkStatusTransition("new", "resolved").allowed).toBe(false);
    expect(checkStatusTransition("resolved", "reopened").allowed).toBe(true);
  });

  it("rule 2: blocks bug investigation tools until expected & actual facts exist", () => {
    expect(checkBugInvestigationFacts("read_logs", "bug", ["expected"]).allowed).toBe(false);
    expect(
      checkBugInvestigationFacts("read_logs", "bug", ["expected", "actual"]).allowed
    ).toBe(true);
    expect(checkBugInvestigationFacts("read_config", "config_ops", []).allowed).toBe(true);
  });

  it("rule 3: blocks PR creation unless latest test run passed with 0 failures", () => {
    expect(checkPrCreation(null).allowed).toBe(false);
    expect(checkPrCreation({ passed: 4, failed: 1 }).allowed).toBe(false);
    expect(checkPrCreation({ passed: 5, failed: 0 }).allowed).toBe(true);
  });

  it("rule 4: restricts patches to sandbox/<service>/src/", () => {
    expect(checkPatchPath("sandbox/collections-service/src/dashboard.js").allowed).toBe(true);
    expect(checkPatchPath("sandbox/collections-service/tests/dashboard.test.js").allowed).toBe(false);
    expect(checkPatchPath("sandbox/dialer-service/config/teams.json").allowed).toBe(false);
    expect(checkPatchPath("lib/agent/runner.ts").allowed).toBe(false);
    expect(checkPatchPath("sandbox/collections-service/src/../../secret.js").allowed).toBe(false);
  });

  it("rule 5: enforces max fix attempts", () => {
    expect(checkFixAttempts(2, 3).allowed).toBe(true);
    expect(checkFixAttempts(3, 3).allowed).toBe(false);
  });

  it("rule 6: blocks PRD approval when conflicts are open or required sections missing", () => {
    expect(
      checkPrdApprovalRequest({
        openConflictsCount: 1,
        sections: {
          problem: "p",
          affected_users: "u",
          goals_and_success_metrics: "baseline 10%, target 20%",
          alternatives_considered: "alt",
          acceptance_criteria: "ac",
        },
      }).allowed
    ).toBe(false);

    expect(
      checkPrdApprovalRequest({
        openConflictsCount: 0,
        sections: {
          problem: "p",
          affected_users: "u",
          goals_and_success_metrics: "target 20%",
          alternatives_considered: "alt",
          acceptance_criteria: "ac",
        },
      }).allowed
    ).toBe(false);

    expect(
      checkPrdApprovalRequest({
        openConflictsCount: 0,
        sections: {
          problem: "p",
          affected_users: "u",
          goals_and_success_metrics: "baseline 10%, target 20%",
          alternatives_considered: "alt",
          acceptance_criteria: "ac",
        },
      }).allowed
    ).toBe(true);
  });

  it("rule 7: blocks ticket creation unless PRD is approved", () => {
    expect(checkCreateTickets("draft").allowed).toBe(false);
    expect(checkCreateTickets("approved").allowed).toBe(true);
  });

  it("rule 8: protects agreed requirements without PM decision", () => {
    expect(checkRequirementMutation("agreed", false).allowed).toBe(false);
    expect(checkRequirementMutation("agreed", true).allowed).toBe(true);
    expect(checkRequirementMutation("proposed", false).allowed).toBe(true);
  });

  it("rule 9: requires validation or human override reason to resolve", () => {
    expect(checkResolveAllowed("investigating", false).allowed).toBe(false);
    expect(checkResolveAllowed("awaiting_validation", false).allowed).toBe(true);
    expect(checkResolveAllowed("investigating", true).allowed).toBe(true);
  });

  it("rule 10: enforces per-run token budget", () => {
    expect(checkTokenBudget(59999, 60000).allowed).toBe(true);
    expect(checkTokenBudget(60000, 60000).allowed).toBe(false);
  });
});
