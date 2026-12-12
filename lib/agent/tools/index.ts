/**
 * Why this file exists:
 * Central tool registry that combines all agent tool groups for a run.
 * Every tool is wrapped with policy checks and audit logging.
 */
import { createConversationTools } from "./conversation";
import { createInvestigationTools } from "./investigation";
import { createFixTools } from "./fix";
import { createPmTools } from "./pm";
import { createOwnershipTools } from "./ownership";
import type { ToolContext } from "./types";

export function createAgentTools(ctx: ToolContext) {
  return {
    ...createConversationTools(ctx),
    ...createInvestigationTools(ctx),
    ...createFixTools(ctx),
    ...createPmTools(ctx),
    ...createOwnershipTools(ctx),
  };
}
