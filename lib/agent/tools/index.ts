/**
 * Why this file exists:
 * Central tool registry that combines all agent tool groups for a run.
 * Every tool is wrapped with policy checks and audit logging.
 */
import { createConversationTools } from "./conversation";
import type { ToolContext } from "./types";

export function createAgentTools(ctx: ToolContext) {
  return {
    ...createConversationTools(ctx),
  };
}
