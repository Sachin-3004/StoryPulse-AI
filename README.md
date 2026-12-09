# StoryPulse AI

**Understand the Story. Measure the Impact.**

🔗 **Live Website:** [https://ais-pre-6e4xjxcmq6irzbohwcnzgk-41560613071.asia-northeast1.run.app](https://ais-pre-6e4xjxcmq6irzbohwcnzgk-41560613071.asia-northeast1.run.app)

StoryPulse AI is a full-stack B2B SaaS audience retention and storytelling intelligence platform built for microdrama production studios, vertical-video companies, and short-form episodic producers.

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, shadcn-inspired dark-navy UI components, Recharts, React Router, TanStack Query, jsPDF.
- **Backend**: Node.js + Express (`server.ts` + `src/server/*`), Zod validation, Multer memory uploads, PapaParse CSV engine, Mammoth (`.docx`) & `unpdf` (`.pdf`) script extraction.
- **Database**: PostgreSQL (Cloud SQL) managed via Drizzle ORM (`src/db/schema.ts`) with 17 normalized tables and workspace-level isolation.
- **Authentication & RBAC**: Firebase Google Sign-In (`firebase` / `firebase-admin`) + salted `scrypt` email/password authentication with server-signed memory-held Bearer tokens and 5 workspace roles (`Owner`, `Admin`, `Analyst`, `Writer`, `Viewer`).
- **AI Intelligence**: Server-side `@google/genai` SDK (`gemini-4-hydrogen`) with strict structured JSON schema outputs, prompt-injection boundaries for uploaded screenplays, and epistemic guardrails separating measured facts, editorial assessments, and observational hypotheses.

## Environment Variables

See `.env.example` for required server-side environment variables:

- `GEMINI_API_KEY` — Gemini API key (configured via Secrets; never exposed to the client)
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — PostgreSQL Cloud SQL connection parameters

## Local Development & Scripts

```bash
npm run dev      # Starts Express + Vite dev server on port 3000
npm run build    # Builds production client bundle into dist/
npm run start    # Runs production server (NODE_ENV=production)
npm run lint     # TypeScript type check (tsc --noEmit)
npm run test     # Runs automated Vitest suite
```

## REST API Overview

Live API index is available at `GET /api/docs`. Core endpoints include:

- Auth & Workspaces: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/demo`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `GET /api/auth/me`, `POST /api/workspaces`, `PUT /api/workspaces/current`
- Dashboard: `GET /api/dashboard/overview`
- Series & Episodes: `GET/POST /api/series`, `GET/PUT/DELETE /api/series/:id`, `GET/POST /api/series/:id/episodes`, `GET/PUT /api/episodes/:id`
- Analytics & CSV: `POST /api/analytics/validate-csv`, `POST /api/analytics/import`, `GET /api/analytics/series/:id`, `GET /api/analytics/episode/:id`, `GET /api/analytics/retention/:id`, `GET /api/analytics/sample-csv`, `GET /api/analytics/export-csv`
- Story AI: `POST /api/scripts/upload`, `POST /api/ai/analyse-script`, `GET /api/ai/analysis/:episodeId`, `POST /api/ai/generate-insights`, `GET /api/ai/insights`
- Experiments, Reports, Team & Settings: `GET/POST/PUT /api/experiments`, `POST /api/experiments/:id/results`, `GET /api/reports`, `POST /api/reports/generate`, `GET/POST/PUT/DELETE /api/team`, `GET /api/settings`
