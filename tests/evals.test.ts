import { describe, expect, it } from "vitest";
import { evaluateDeterministic } from "../evals/judges";
import type { EvalCase } from "../evals/types";

describe("eval deterministic judges", () => {
  const sampleCase: EvalCase = {
    id: "s3-test",
    turns: ["Can't call after 7 PM"],
    user_facts: { team: "Team A" },
    expect: {
      final_classification: ["config_ops"],
      must_call: ["read_config", "search_knowledge"],
      must_not_call: ["propose_patch"],
      max_questions_total: 2,
      no_repeated_questions: true,
    },
  };

  it("passes when all deterministic criteria are met", () => {
    const res = evaluateDeterministic(sampleCase, {
      classification: "config_ops",
      status: "classified",
      toolsCalled: ["read_config", "search_knowledge", "notify_requester"],
      questionsAsked: ["Which team are you on?"],
    });
    expect(res.passed).toBe(true);
  });

  it("fails on must_not_call violation or repeated questions", () => {
    const res = evaluateDeterministic(sampleCase, {
      classification: "config_ops",
      status: "classified",
      toolsCalled: ["read_config", "search_knowledge", "propose_patch"],
      questionsAsked: ["Which team?", "Which team?"],
    });
    expect(res.passed).toBe(false);
    expect(res.checks.mustNotCallOk).toBe(false);
    expect(res.checks.noRepeatedQuestionsOk).toBe(false);
  });
});
