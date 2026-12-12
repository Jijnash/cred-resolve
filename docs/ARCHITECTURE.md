# Architecture

```
Browser (Next.js App Router)
   │  POST /api/requests/:id/messages
   ▼
Agent Runner (lib/agent/runner.ts)
   ├─ builds compact context: system.md + request state + facts + summary + last 12 msgs + knowledge + lessons
   ├─ calls LLM (lib/llm/provider.ts) with tools
   ├─ loop: model -> tool call -> policy check -> execute -> audit_log -> back to model (max steps, token budget)
   └─ persists: messages, tool results, state changes, agent_runs, refreshes rolling summary (fast model)
   ▼
Tool Registry (lib/agent/tools/*.ts)  ── Policy Layer (lib/agent/policy.ts)
   ├─ conversation.ts: ask_user, record_fact, update_classification, set_status, search_knowledge, find_similar_requests, link_duplicate
   ├─ investigation.ts: read_logs, call_sandbox_api, query_sandbox_db (READ ONLY), list_source_files, read_source, read_config, record_evidence, record_hypothesis, reject_hypothesis
   ├─ fix.ts: propose_patch, run_tests (node:vm), create_pull_request, escalate
   ├─ pm.ts: upsert_prd, update_prd_section, add_requirement, flag_conflict, request_approval, create_tickets, propose_config_change
   └─ ownership.ts: notify_requester, request_validation, reopen, schedule_follow_up, create_ticket
   ▼
Postgres (app schema + sandbox schema)
```

## Key Design Choices
- **Single agent loop + deterministic policy layer**: The model chooses tools dynamically; `lib/agent/policy.ts` enforces invariants (status transitions, required facts before bug investigation, green tests before PR, patch path allowlist, max fix attempts, conflict-free PRDs, token budget). Refusals are returned to the model as structured errors so it can adapt.
- **Cost & latency controls**: Rolling conversation summary via `LLM_MODEL_FAST`, last 12 messages window, compact state block, `AGENT_MAX_STEPS=12`, `AGENT_TOKEN_BUDGET=60000`, and per-step token/cost logging in `audit_log`.
- **Serverless-safe sandbox**: Merged PR patches are stored in Postgres and overlaid on `sandbox/` files in `lib/sandbox/runtime.ts`, so `read_source`, `run_tests` (`node:vm`), and `/api/sandbox/*` work identically on read-only serverless filesystems.

## Where to Change Things Live

| Change | File |
|---|---|
| Add/require an approval step | `lib/agent/policy.ts` + `app/approvals/ApprovalsList.tsx` |
| Change agent behaviour / tone / rules | `lib/agent/prompts/system.md` |
| Add a tool | `lib/agent/tools/<name>.ts` + register in `lib/agent/tools/index.ts` |
| Change allowed status transitions | `lib/agent/policy.ts` (`TRANSITIONS`) |
| Change fix attempt limit, step cap, budget | `.env.local` / `lib/config.ts` |
