import { generateText } from "ai";
import { getModel } from "@/lib/llm/provider";
import type { DeterministicChecks, EvalCase } from "./types";

export function evaluateDeterministic(
  evalCase: EvalCase,
  actual: {
    classification: string | null;
    status: string;
    toolsCalled: string[];
    questionsAsked: string[];
  }
): { passed: boolean; checks: DeterministicChecks } {
  const exp = evalCase.expect;

  const classificationOk =
    !exp.final_classification ||
    (actual.classification !== null &&
      exp.final_classification.includes(actual.classification));

  const calledSet = new Set(actual.toolsCalled);
  const mustCallOk =
    !exp.must_call || exp.must_call.every((t) => calledSet.has(t));

  const mustNotCallOk =
    !exp.must_not_call || exp.must_not_call.every((t) => !calledSet.has(t));

  const maxQuestionsOk =
    exp.max_questions_total === undefined ||
    actual.questionsAsked.length <= exp.max_questions_total;

  // Simple duplicate question check (normalized lowercase prefix/exact)
  const normalizedQs = actual.questionsAsked.map((q) =>
    q.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim()
  );
  const noRepeatedQuestionsOk =
    !exp.no_repeated_questions ||
    new Set(normalizedQs).size === normalizedQs.length;

  const finalStatusOk =
    !exp.final_status_in || exp.final_status_in.includes(actual.status);

  const passed =
    classificationOk &&
    mustCallOk &&
    mustNotCallOk &&
    maxQuestionsOk &&
    noRepeatedQuestionsOk &&
    finalStatusOk;

  return {
    passed,
    checks: {
      classificationOk,
      mustCallOk,
      mustNotCallOk,
      maxQuestionsOk,
      noRepeatedQuestionsOk,
      finalStatusOk,
    },
  };
}

export async function judgeQualityWithLlm(params: {
  caseId: string;
  initialPrompt: string;
  questionsAsked: string[];
  finalClassification: string | null;
}): Promise<{ score: number; note: string } | null> {
  try {
    const { text } = await generateText({
      model: getModel("fast"),
      system:
        "You are an impartial evaluator. Rate the AI agent's question quality and triage on a 1-5 scale. Reply strictly as JSON: {\"score\": <1-5>, \"note\": \"<1 sentence>\"}.",
      prompt: JSON.stringify(params),
    });
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { score?: number; note?: string };
    if (typeof parsed.score === "number") {
      return { score: parsed.score, note: parsed.note ?? "" };
    }
    return null;
  } catch {
    return null;
  }
}
