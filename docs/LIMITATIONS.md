# Known Limitations & Scope

## Implemented
- Single general-purpose agent loop with 25+ tools across conversation, investigation, patching, PM/PRD management, and ownership.
- 10 deterministic policy guardrails in `lib/agent/policy.ts` with unit tests.
- Collections & Dialer sandbox (`sandbox/`) with `node:vm` test execution, read-only SQL (`BEGIN READ ONLY`, `statement_timeout=3s`, `sandbox` schema only), and DB-overlaid merged patches.
- Immutable PRD versions, requirement conflict detection, PM conflict resolution, and human-in-the-loop approvals (`/approvals`).
- Failure injection console (`/admin`) and full `audit_log` trace per request.
- 15-case evaluation framework (`evals/run.ts`) with deterministic checks and LLM-as-judge.

## Partly Implemented / Stubbed
- **Demo Authentication**: `/login` uses a seeded user picker with an HMAC-signed httpOnly cookie (`SESSION_SECRET`) instead of passwords or SSO. Sufficient to demonstrate server-side RBAC, not for production auth.
- **Local Pull Requests**: `create_pull_request` creates a local PR record in Postgres with diff and test results rather than opening a real GitHub PR via Octokit.
- **In-App Notifications & Manual/Cron Follow-ups**: `notify_requester` and `/api/followups/run` post in-app messages; real Slack/email delivery is stubbed.
- **Full-Text Knowledge Retrieval**: Uses Postgres `tsvector` + `ILIKE` fallback rather than `pgvector` semantic embeddings.
- **`node:vm` Sandbox**: Runs sandbox JS with a 2-second timeout. `node:vm` is not a hard security boundary for untrusted arbitrary code, which is acceptable here because only seeded sandbox JS is executed.
- **Eval Set & LLM Judge**: The 15-case suite is small, and LLM-as-judge scores are non-deterministic and reported separately from deterministic checks. (Live `npm run eval` results require `DATABASE_URL` and `GOOGLE_GENERATIVE_AI_API_KEY` to be configured.)
- **Single-Tenant**: All requests share one organization/workspace.
