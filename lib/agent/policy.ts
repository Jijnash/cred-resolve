/**
 * Why this file exists:
 * Enforces deterministic safety and workflow guardrails in plain TypeScript.
 * The LLM decides *what* tool to call; this policy layer decides *whether* it is
 * allowed in the current state and returns a structured refusal reason if not.
 */

export type RequestStatus =
  | "new"
  | "gathering"
  | "classified"
  | "investigating"
  | "defining"
  | "duplicate"
  | "fix_proposed"
  | "pr_open"
  | "awaiting_approval"
  | "approved"
  | "in_progress"
  | "awaiting_validation"
  | "resolved"
  | "reopened"
  | "escalated"
  | "needs_human";

export const TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  new: ["gathering", "classified", "duplicate", "escalated", "needs_human"],
  gathering: [
    "classified",
    "investigating",
    "defining",
    "duplicate",
    "escalated",
    "needs_human",
  ],
  classified: [
    "gathering",
    "investigating",
    "defining",
    "duplicate",
    "awaiting_approval",
    "awaiting_validation",
    "escalated",
    "needs_human",
  ],
  investigating: [
    "classified",
    "fix_proposed",
    "awaiting_approval",
    "awaiting_validation",
    "escalated",
    "needs_human",
  ],
  defining: [
    "classified",
    "awaiting_approval",
    "escalated",
    "needs_human",
  ],
  duplicate: ["awaiting_validation", "resolved", "escalated", "needs_human"],
  fix_proposed: [
    "investigating",
    "pr_open",
    "escalated",
    "needs_human",
  ],
  pr_open: ["awaiting_validation", "investigating", "escalated", "needs_human"],
  awaiting_approval: [
    "approved",
    "defining",
    "investigating",
    "awaiting_validation",
    "escalated",
    "needs_human",
  ],
  approved: ["in_progress", "awaiting_validation", "escalated", "needs_human"],
  in_progress: ["awaiting_validation", "escalated", "needs_human"],
  awaiting_validation: [
    "resolved",
    "reopened",
    "escalated",
    "needs_human",
  ],
  resolved: ["reopened", "escalated", "needs_human"],
  reopened: [
    "investigating",
    "defining",
    "gathering",
    "escalated",
    "needs_human",
  ],
  escalated: ["investigating", "defining", "reopened", "needs_human"],
  needs_human: [
    "gathering",
    "classified",
    "investigating",
    "defining",
    "escalated",
  ],
};

export interface PolicyDecision {
  allowed: boolean;
  reason?: string;
}

const INVESTIGATION_TOOLS = new Set([
  "read_logs",
  "call_sandbox_api",
  "query_sandbox_db",
  "list_source_files",
  "read_source",
  "read_config",
  "propose_patch",
  "run_tests",
  "create_pull_request",
]);

export function checkStatusTransition(
  fromStatus: string,
  toStatus: string
): PolicyDecision {
  if (fromStatus === toStatus) return { allowed: true };
  const allowedTargets = TRANSITIONS[fromStatus as RequestStatus];
  if (!allowedTargets) {
    return { allowed: false, reason: `Unknown current status: ${fromStatus}` };
  }
  if (!allowedTargets.includes(toStatus as RequestStatus)) {
    return {
      allowed: false,
      reason: `Transition from '${fromStatus}' to '${toStatus}' is not allowed. Allowed: ${allowedTargets.join(", ")}`,
    };
  }
  return { allowed: true };
}

export function checkBugInvestigationFacts(
  toolName: string,
  classification: string | null,
  factKeys: string[]
): PolicyDecision {
  if (!INVESTIGATION_TOOLS.has(toolName)) return { allowed: true };
  if (classification !== "bug") return { allowed: true };

  const normalized = new Set(factKeys.map((k) => k.toLowerCase().trim()));
  const hasExpected = normalized.has("expected");
  const hasActual = normalized.has("actual");
  if (!hasExpected || !hasActual) {
    return {
      allowed: false,
      reason:
        "Policy rule 2: Before running bug investigation tools, both 'expected' and 'actual' facts must be recorded via record_fact.",
    };
  }
  return { allowed: true };
}

export function checkPatchPath(path: string): PolicyDecision {
  const clean = path.replace(/\\/g, "/");
  if (clean.includes("..")) {
    return { allowed: false, reason: "Policy rule 4: Path traversal '..' is forbidden." };
  }
  if (!/^sandbox\/[^/]+\/src\/.+/.test(clean)) {
    return {
      allowed: false,
      reason:
        "Policy rule 4: Patches may only modify files under sandbox/<service>/src/. Tests and config cannot be patched.",
    };
  }
  return { allowed: true };
}

export function checkFixAttempts(
  attemptCount: number,
  maxFixAttempts: number
): PolicyDecision {
  if (attemptCount >= maxFixAttempts) {
    return {
      allowed: false,
      reason: `Policy rule 5: Max fix attempts (${maxFixAttempts}) reached. Call escalate with the full investigation packet.`,
    };
  }
  return { allowed: true };
}

export function checkPrCreation(
  latestTestRun: { passed: number; failed: number } | null
): PolicyDecision {
  if (!latestTestRun) {
    return {
      allowed: false,
      reason: "Policy rule 3: Cannot create PR before running tests on this patch.",
    };
  }
  if (latestTestRun.failed > 0 || latestTestRun.passed <= 0) {
    return {
      allowed: false,
      reason: `Policy rule 3: Cannot create PR because tests are not green (passed=${latestTestRun.passed}, failed=${latestTestRun.failed}).`,
    };
  }
  return { allowed: true };
}

export function checkPrdApprovalRequest(params: {
  openConflictsCount: number;
  sections: Record<string, unknown>;
}): PolicyDecision {
  if (params.openConflictsCount > 0) {
    return {
      allowed: false,
      reason: `Policy rule 6: Cannot request PRD approval while ${params.openConflictsCount} requirement conflict(s) remain open.`,
    };
  }

  const required = [
    "problem",
    "affected_users",
    "goals_and_success_metrics",
    "alternatives_considered",
    "acceptance_criteria",
  ];
  const missing: string[] = [];
  for (const key of required) {
    const val = params.sections[key];
    if (
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim().length === 0) ||
      (Array.isArray(val) && val.length === 0)
    ) {
      missing.push(key);
    }
  }
  if (missing.length > 0) {
    return {
      allowed: false,
      reason: `Policy rule 6: Cannot request PRD approval with empty required sections: ${missing.join(", ")}.`,
    };
  }

  // Ensure goals_and_success_metrics includes a baseline
  const metricsText = JSON.stringify(params.sections.goals_and_success_metrics).toLowerCase();
  if (!metricsText.includes("baseline")) {
    return {
      allowed: false,
      reason:
        "Policy rule 6: goals_and_success_metrics must include a baseline, target, and measurement method.",
    };
  }

  return { allowed: true };
}

export function checkCreateTickets(prdStatus: string | null): PolicyDecision {
  if (prdStatus !== "approved") {
    return {
      allowed: false,
      reason: `Policy rule 7: Engineering tickets can only be created from an 'approved' PRD (current status: ${prdStatus ?? "none"}).`,
    };
  }
  return { allowed: true };
}

export function checkRequirementMutation(
  currentStatus: string,
  hasPmDecision: boolean
): PolicyDecision {
  if (currentStatus === "agreed" && !hasPmDecision) {
    return {
      allowed: false,
      reason:
        "Policy rule 8: An 'agreed' requirement can never be edited directly; it may only be superseded via an explicit PM decision.",
    };
  }
  return { allowed: true };
}

export function checkResolveAllowed(
  fromStatus: string,
  hasHumanOverrideReason: boolean
): PolicyDecision {
  if (fromStatus === "awaiting_validation" || hasHumanOverrideReason) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason:
      "Policy rule 9: A request can only become 'resolved' after requester validation (from awaiting_validation) or an explicit PM/engineer close with reason.",
  };
}

export function checkTokenBudget(
  tokensUsed: number,
  budget: number
): PolicyDecision {
  if (tokensUsed >= budget) {
    return {
      allowed: false,
      reason: `Policy rule 10: Per-run token budget (${budget}) exceeded (${tokensUsed} used).`,
    };
  }
  return { allowed: true };
}
