# Deployment Guide (Supabase + Vercel)

1. **Database (Supabase)**:
   - Create a Supabase Postgres project and copy the connection string (`DATABASE_URL`).
   - Run locally against that URL:
     ```bash
     npm run db:push
     npm run seed
     ```
2. **App (Vercel)**:
   - Import the Git repository into Vercel.
   - Set environment variables in Vercel Project Settings:
     - `LLM_PROVIDER=google`
     - `LLM_MODEL=gemini-2.5-flash`
     - `LLM_MODEL_FAST=gemini-2.5-flash-lite`
     - `GOOGLE_GENERATIVE_AI_API_KEY=<your-key>`
     - `DATABASE_URL=<supabase-postgres-url>`
     - `SESSION_SECRET=<random-32-char-secret>`
   - `app/api/requests/route.ts`, `app/api/requests/[id]/messages/route.ts`, `app/api/requests/[id]/retry/route.ts`, and `app/api/requests/[id]/validate/route.ts` export `maxDuration = 60`.
   - Optional: configure a Vercel Cron job calling `POST /api/followups/run` if you want automated periodic follow-up reminders.
   - **Alternative**: If Vercel Hobby timeout limits are tight, deploy as a standard Node web service on Render (`npm run build && npm start`).
