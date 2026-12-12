# Autonomous AI Product & Engineering Agent

- **Live URL**: https://cred-resolve-briim5jke-njijnash18-7897.vercel.app/
- **Repository**: https://github.com/Jijnash/cred-resolve

An AI-native platform that takes ambiguous natural-language issues and product requests from initial triage through investigation, sandbox bug resolution or PRD authoring, human-in-the-loop approvals, validation, and closure.

## Stack
- **App**: Next.js 15 (App Router) + TypeScript + Tailwind CSS
- **Database**: PostgreSQL + Drizzle ORM (`app` and `sandbox` schemas)
- **LLM**: Vercel AI SDK (`ai` v4) with env-configurable provider (`google`, `openai`, `anthropic`, `groq`)
- **Sandbox Execution**: In-process `node:vm` with 2-second timeout + Postgres-overlaid merged patches
- **Tests**: Vitest

## Setup

1. Copy `.env.example` to `.env.local` and fill in `DATABASE_URL`, `SESSION_SECRET`, and your LLM API key (e.g. `GOOGLE_GENERATIVE_AI_API_KEY`):
   ```bash
   cp .env.example .env.local
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Push the Drizzle schema and seed demo data:
   ```bash
   npm run db:push
   npm run seed
   ```
4. Start the dev server:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000/login` and pick a demo user:
   - **Riya** (`requester`, Operations)
   - **Karan** (`requester`, Compliance)
   - **Arjun** (`engineer`, Engineering)
   - **Meera** (`pm`, Product)
   - **Admin** (`admin`, Platform)

## Verification & Evals
- `npm run typecheck` — TypeScript check
- `npm run lint` — ESLint
- `npm test` — Vitest unit tests (auth, policy guardrails, sandbox `node:vm` tests, dialer window, eval judges)
- `npm run eval` — Runs the 15-case evaluation suite against the live DB & LLM and writes `docs/EVAL_RESULTS.md`
