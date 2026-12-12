/**
 * Central configuration read from environment variables.
 * Model IDs and guardrails are never hardcoded in business logic.
 */
export const config = {
  llmProvider: (process.env.LLM_PROVIDER || "google") as
    | "google"
    | "openai"
    | "anthropic"
    | "groq",
  llmModel: process.env.LLM_MODEL || "gemini-3.5-flash-lite",
  llmModelFast: process.env.LLM_MODEL_FAST || "gemini-3.5-flash-lite",
  agentMaxSteps: Number(process.env.AGENT_MAX_STEPS || 12),
  agentTokenBudget: Number(process.env.AGENT_TOKEN_BUDGET || 150000),
  maxFixAttempts: Number(process.env.MAX_FIX_ATTEMPTS || 3),
  sessionSecret:
    process.env.SESSION_SECRET || "dev-local-session-secret-change-in-prod",
};
