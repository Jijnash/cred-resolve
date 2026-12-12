# Decision Log

Every architectural or product trade-off made during the build is recorded here.

## D-001 Stack: Next.js App Router + Postgres (Drizzle) + Vercel AI SDK
- **Considered**: (a) Separate FastAPI backend + React SPA, (b) Next.js App Router monolith with Postgres + Drizzle + Vercel AI SDK
- **Chose**: (b)
- **Why**: One deployable unit on Vercel, shared TypeScript types between UI, API routes, and agent tools, and Drizzle gives plain SQL control + Postgres full-text search without an extra vector DB.
- **Trade-off**: Serverless function execution time limits on Vercel (mitigated with step caps, token budgets, and `maxDuration`); would split out a worker queue if runs exceeded ~60s.
- **Revisit if**: Agent runs regularly need >60s or background multi-hour workflows.

## D-002 Single agent loop + policy layer instead of a fixed state-machine workflow
- **Considered**: (a) LangGraph-style graph per request type, (b) multi-agent (PM agent + Eng agent), (c) one agent + tools + policy guardrails
- **Chose**: (c)
- **Why**: The assignment asks for dynamic decisions rather than hardcoded workflows. One loop is easier to explain, debug, and modify live in an interview; guardrails live in plain pure functions (`lib/agent/policy.ts`) with unit tests.
- **Trade-off**: Less parallelism, and the system prompt carries more responsibility; mitigated by deterministic policy checks and evals.
- **Revisit if**: Tool count grows past ~30 or PM/Eng contexts crowd each other.

## D-003 Policy layer as pure guardrail functions
- **Considered**: (a) Relying solely on prompt instructions, (b) deterministic policy functions checked before every tool execution
- **Chose**: (b)
- **Why**: Prompts are probabilistic; safety invariants (no PR without green tests, no approval with open conflicts, max fix attempts, RBAC) must hold even under prompt injection or model mistakes. Refusal reasons are returned to the model so it can adapt.
- **Trade-off**: Slightly more boilerplate per tool; mitigated by keeping all rules in `lib/agent/policy.ts`.
- **Revisit if**: Rules need per-tenant dynamic configuration.

## D-004 Postgres full-text search (`tsvector`) instead of pgvector embeddings
- **Considered**: (a) pgvector + embedding pipeline, (b) Postgres `tsvector` / `websearch_to_tsquery` + `ILIKE` fallback
- **Chose**: (b)
- **Why**: Zero external embedding API dependency, deterministic, fast, and works out of the box on any Postgres instance within the 11-hour build budget.
- **Trade-off**: Misses pure synonyms when keywords don't overlap.
- **Revisit if**: Knowledge base grows large enough that synonym recall matters.

## D-005 Local PR records in Postgres instead of real GitHub PRs
- **Considered**: (a) GitHub App / Octokit integration, (b) local `pull_requests` + `patches` tables with diff viewer and engineer merge in UI
- **Chose**: (b)
- **Why**: No external OAuth/repo credentials needed to run or demo; keeps all actions strictly inside the sandbox.
- **Trade-off**: Doesn't exercise GitHub webhooks or git CLI branch pushes.
- **Revisit if**: Integrating with a real engineering repository.

## D-006 In-process `node:vm` test runner + DB-backed merged patches instead of Docker/disk writes
- **Considered**: (a) Spawning child processes / Docker per test run and mutating files on disk, (b) `node:vm` with 2s timeout + overlaying merged patches from Postgres
- **Chose**: (b)
- **Why**: Vercel serverless has a read-only filesystem and no Docker daemon. `node:vm` runs in-process with a timeout, and storing merged patches in Postgres makes `/api/sandbox/*` and `run_tests` work identically locally and in production.
- **Trade-off**: `node:vm` is not a hard security sandbox for untrusted code (acceptable here because only our seeded sandbox JS runs).
- **Revisit if**: Supporting arbitrary user-submitted code or non-JS runtimes.

## D-007 Demo user-picker auth with signed httpOnly cookie
- **Considered**: (a) Full email/password + OAuth, (b) `/login` user picker setting an HMAC-signed httpOnly cookie
- **Chose**: (b)
- **Why**: Demonstrates server-side RBAC across 4 roles (`requester`, `engineer`, `pm`, `admin`) without blocking evaluators on signup flows.
- **Trade-off**: Not suitable for production authentication (documented in `LIMITATIONS.md`).
- **Revisit if**: Deploying beyond demo/evaluation.

## D-008 Immutable PRD versions + explicit decision records for agreed requirements
- **Considered**: (a) Mutable PRD JSON blob, (b) append-only `prd_versions` + `requirements` with `proposed/agreed/superseded/conflicted` statuses
- **Chose**: (b)
- **Why**: Directly satisfies Scenario 4: conflicting stakeholder input cannot silently overwrite an agreed requirement; conflicts are flagged and resolved via an explicit PM decision.
- **Trade-off**: Slightly more UI and DB complexity for version diffs.
- **Revisit if**: Never — auditability of requirement changes is core.

## D-009 Cost and latency controls
- **Considered**: (a) Single frontier model for everything + full chat history, (b) main model for agent loop + fast model for rolling summaries/eval judge + step cap + token budget
- **Chose**: (b)
- **Why**: Keeps per-request latency and token cost bounded and observable in `audit_log`.
- **Trade-off**: Rolling summary can drop minor conversational phrasing (mitigated by storing structured `facts`).
- **Revisit if**: Context window pricing drops or longer transcripts are needed.
