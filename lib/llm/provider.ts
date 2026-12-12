/**
 * Why this file exists:
 * Centralizes LLM provider selection (google | openai | anthropic | groq) and
 * reads model IDs exclusively from environment variables via lib/config.ts.
 */
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV1 } from "ai";
import { config } from "@/lib/config";

export function getModel(tier: "main" | "fast" = "main"): LanguageModelV1 {
  const modelId = tier === "fast" ? config.llmModelFast : config.llmModel;

  switch (config.llmProvider) {
    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
      });
      return google(modelId);
    }
    case "openai": {
      const openai = createOpenAI({
        apiKey: process.env.OPENAI_API_KEY,
      });
      return openai(modelId);
    }
    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
      });
      return anthropic(modelId);
    }
    case "groq": {
      const groq = createGroq({
        apiKey: process.env.GROQ_API_KEY,
      });
      return groq(modelId);
    }
    default:
      throw new Error(`Unsupported LLM_PROVIDER: ${config.llmProvider}`);
  }
}

export function estimateCostUsd(
  tokensIn: number,
  tokensOut: number,
  tier: "main" | "fast" = "main"
): number {
  // Approximate per-1M token rates (USD) for observability awareness
  const inRate = tier === "fast" ? 0.075 : 0.15;
  const outRate = tier === "fast" ? 0.3 : 0.6;
  const cost = (tokensIn / 1_000_000) * inRate + (tokensOut / 1_000_000) * outRate;
  return Number(cost.toFixed(6));
}
