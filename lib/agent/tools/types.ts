/**
 * Why this file exists:
 * Shared types and helper wrapper for agent tools so every tool enforces
 * policy checks, writes an audit_log row, and returns structured { ok, data | error }.
 */
import type { SessionUser } from "@/lib/auth";

export interface ToolContext {
  requestId: string;
  runId: string;
  actingUser: SessionUser;
  onAskUser?: (questions: string[], why: string) => void;
}

export interface ToolResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
