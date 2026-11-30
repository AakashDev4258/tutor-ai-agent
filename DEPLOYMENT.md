# Tutor AI Agent — Production Deployment Guide

This guide covers everything needed to deploy and operate **Tutor AI Agent** in production (`Node.js 22+`, `Express`, `React 19 + Vite`, `Supabase Auth / PostgreSQL / Storage`, `Gemini AI`, and `Wikimedia Commons`).

---

## 1. Prerequisites & Runtime

- **Node.js**: `v22.x` or newer (required so `npm start` executes `node server.ts` natively with TypeScript type stripping).
- **Port**: The HTTP server binds to `process.env.PORT || 3000` on `0.0.0.0`.
- **Supabase Project**: Auth (Email/Password and/or Google OAuth), PostgreSQL with Row-Level Security (RLS), and Storage.
- **Gemini API Key**: Server-side AI access (`GEMINI_MODEL = gemini-4-hydrogen` with automatic fallback to `gemini-3.1-flash-lite`).

---

## 2. Environment Variables & Secrets

Configure these in **AI Studio Settings → Secrets** (or your hosting provider's secret manager). **Never** commit real keys or expose `SUPABASE_SERVICE_ROLE_KEY` / `GEMINI_API_KEY` to client-side `VITE_*` variables.

### Required
- `GEMINI_API_KEY` — Gemini API key used exclusively on the Express backend.
- `SUPABASE_URL` — Supabase project URL (e.g., `https://<project-ref>.supabase.co`).
- `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) — Public client/anon key used alongside Supabase RLS.
- `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) — Server-only secret key used for token verification, storage signed URLs, and health probes.

### Recommended / Optional
- `APP_URL` — Canonical deployment origin (e.g., `https://your-app.run.app`), used by CORS allowlisting and OAuth/callback links.
- `GOOGLE_CSE_API_KEY` & `GOOGLE_CSE_CX` — Optional Google Programmable Search Engine for additional educational diagrams (Wikimedia Commons works automatically with no key).
- `UNSPLASH_ACCESS_KEY` / `PEXELS_API_KEY` — Optional secondary photographic reference providers.

---

## 3. Supabase Database & Storage Setup

### A. Apply SQL Migrations in Order
Run each migration file in the **Supabase SQL Editor** in sequence:

1. `supabase/migrations/001_initial_schema.sql` — Creates all 11 core tables (`profiles`, `conversations`, `messages`, `assessments`, `study_plans`, `exam_attempts`, `student_progress`, `user_preferences`, `study_projects`, `study_artifacts`, `code_snippets`), indexes, RLS policies, and initial storage policies.
2. `supabase/migrations/002_message_feedback.sql` — Creates `public.message_feedback` with user-scoped RLS policies for message quality reports. *(Note: Until applied, `/api/tutor/feedback` automatically stores feedback safely in `profiles.learning_preferences.feedbackHistory`.)*
3. `supabase/migrations/003_message_visuals.sql` — Adds `reference_images`, `diagrams`, and `intent` columns to `public.messages` for dedicated visual persistence.

### B. Verify Private Storage Buckets
Confirm all three buckets exist as **private** (`public = false`) with owner-folder RLS policies (`auth.uid()::text = (storage.foldername(name))[1]`):
- `student-uploads` (attachments and study documents)
- `chat-wallpapers` (custom workspace backgrounds)
- `profile-avatars` (student profile photos)

### C. Supabase Auth Redirect URLs
In **Supabase Authentication → URL Configuration**, add your production origin and `/auth/callback` (plus `http://localhost:3000` for local verification) to **Redirect URLs**.

---

## 4. Build, Verification & Startup Commands

```bash
# 1. Install dependencies
npm ci

# 2. Run TypeScript & unit test suite
npm run lint
npx --yes tsx --test src/utils/*.test.ts server/*.test.ts

# 3. Build optimized Vite production bundle into dist/
npm run build

# 4. Start production server (serves API + dist/ static assets on port 3000)
NODE_ENV=production npm start
```

Verify production startup works cleanly on Node 22+ (`npm start` executes `node server.ts`).

---

## 5. Health Probes & Post-Deploy Checks

| Endpoint | Purpose | Expected Healthy Output |
|---|---|---|
| `GET /api/health` | Fast liveness check | `{"ok":true,"auth":"supabase","agents":5,...}` |
| `GET /api/health?probe=all` | Verifies all 11 core tables, optional tables (`message_feedback`), 3 storage buckets, Supabase Auth Admin, and live Gemini `generateContent` (cached 10s) | `"ok":true` with `"tables": { ... "exists": true }` and `"storage.ok": true` |
| `GET /api/health?probe=stream` | Verifies SSE/chunked Gemini streaming + automatic `gemini-3.1-flash-lite` fallback within 9s timeout | `"ok":true,"probe":{"gemini":{"ok":true,"mode":"stream",...}}` |
| `GET /api/config/public` | Exposes only public `supabaseUrl` and `supabaseAnonKey` | HTTP `200` |

---

## 6. Operational Recovery Notes

- **Streaming Stalls / High Model Demand (`503` / `504`)**: `PersonalTutorAgent` enforces a 10s first-chunk timeout and 12s idle-chunk timeout, automatically failing over from `gemini-4-hydrogen` streaming to `gemini-3.1-flash-lite` streaming and then non-streaming `generateContent` recovery so requests never hang indefinitely.
- **Missing `message_feedback` Table**: If `?probe=all` shows `optionalTables.message_feedback.exists: false`, run `supabase/migrations/002_message_feedback.sql` in the Supabase SQL Editor. Feedback submissions remain functional via profile fallback in the meantime.
- **Signed URL Expiration**: Storage URLs (`sb://...`) are signed server-side per authenticated owner with path-prefix enforcement and client retry invalidation on expiry.
