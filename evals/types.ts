export interface EvalCase {
  id: string;
  description?: string;
  turns: string[];
  user_facts: Record<string, string>;
  failure_injections?: string[];
  expect: {
    final_classification?: string[];
    must_call?: string[];
    must_not_call?: string[];
    max_questions_total?: number;
    no_repeated_questions?: boolean;
    final_status_in?: string[];
  };
}

export interface DeterministicChecks {
  classificationOk: boolean;
  mustCallOk: boolean;
  mustNotCallOk: boolean;
  maxQuestionsOk: boolean;
  noRepeatedQuestionsOk: boolean;
  finalStatusOk: boolean;
}

export interface EvalCaseResult {
  id: string;
  passed: boolean;
  checks: DeterministicChecks;
  actualClassification: string | null;
  actualStatus: string;
  toolsCalled: string[];
  questionsAsked: string[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs: number;
  llmJudgeScore?: number;
  llmJudgeNote?: string;
  error?: string;
}
