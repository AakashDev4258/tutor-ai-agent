# Security Summary

**Reviewed Files**: 22  
**Issues Resolved**: 5  

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Rate Limiter Memory Leak | `server/supabaseAuthMiddleware.ts` | 250 | Per-user rate limiter buckets were added to an in-memory map (`requestBuckets`) and never evicted for inactive users, allowing gradual memory growth over long uptimes. | Medium | Fixed | Added `pruneRateLimiterBuckets` with stale-entry expiration and a bounded 2,000-bucket cap (`MAX_RATE_LIMIT_BUCKETS`), invoked automatically during traffic checks. |
| Missing Input & Bounds Validation | `server/validation.ts`, `server.ts` | 351–565 | Several AI grading and evaluation endpoints (`/api/tutor/quiz`, `/api/agents/assessment/evaluate`, `/api/agents/exam/evaluate`, `/api/agents/progress/evaluate`) forwarded client arrays and numbers without schema checks or numeric clamping, risking invalid DB score values or oversized prompts. | Medium | Fixed | Added strict validators (`validateIncomingQuizPayload`, `validateDiagnosticEvaluationPayload`, `validateExamEvaluationPayload`, `sanitizeProgressAttemptsInput`) rejecting malformed requests with HTTP `400` and clamping scores/points within safe bounds. |
| Markdown Link Protocol Safety | `src/utils/safeUrl.ts`, `src/components/ChatViewport.tsx`, `src/components/AgentViews.tsx` | 291 | Markdown links rendered via `react-markdown` did not explicitly reject unsafe URI schemes such as `javascript:` or `data:` or enforce `rel="noopener noreferrer"` on external links. | Medium | Fixed | Added `sanitizeMarkdownHref` allowing only `http:`, `https:`, `mailto:`, `#fragment`, and safe `/path` references, stripping control-character bypasses and rendering disallowed links as inert text. |
| Missing HTTP Security Headers & Permissive CORS | `server.ts` | 91 | Express responses omitted `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, exposed `X-Powered-By`, and lacked explicit `/api/*` origin enforcement. | Medium | Fixed | Disabled `X-Powered-By`, added standard browser hardening headers (`nosniff`, strict referrer, scoped permissions) without blocking iframe preview, and enforced strict same-host / `APP_URL` CORS for `/api/*`. |
| Unthrottled Live Diagnostic Probe | `server.ts` | 186 | Repeated requests to `/api/health?probe=all` or `?probe=stream` immediately triggered external Supabase and Gemini calls on every hit, enabling unnecessary quota or resource exhaustion. | Low | Fixed | Added a 10-second per-mode probe response cache (`SUPABASE_PROBE_CACHE_MS`) and a 9-second stream timeout guard on `?probe=stream`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Authentication Boundaries | `server/supabaseAuthMiddleware.ts`, `server.ts` | All 15 AI, media, feedback, and storage POST endpoints require a verified Supabase Bearer JWT (`requireSupabaseAuth`) and return HTTP `401` when absent or invalid. |
| Secrets & API Keys | `server/geminiClient.ts`, `server.ts` | `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are read strictly on the server via `process.env` and never bundled into `VITE_*` client assets. |
| Private Storage Access | `server/storageHelpers.ts`, `server.ts` | Upload and signed-URL operations enforce owner-scoped folder prefixes (`<uid>/...`) and bucket allowlists (`student-uploads`, `chat-wallpapers`, `profile-avatars`). |
| Attachment & Audio Validation | `server/validation.ts` | Uploaded images and PDFs are verified against binary magic bytes (PNG/JPEG/PDF) and MIME/size limits before AI processing. |
| Dependency Supply Chain | `package.json`, `bun.lock` | `bun audit` checked all 548 packages and reported 0 known vulnerabilities. |

---

## PoC Verification

### 1. Missing Schema Validation on Exam Grading Endpoint
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Request Payload & Unbounded Numeric Scores |
| Impact | Medium |
| Affected File | `server/validation.ts:458`, `server.ts:1064` |
| Test Scenario | `POST /api/agents/exam/evaluate` with `{"questions": []}` or out-of-range point weights (`points: 500`) |

#### How It Was Fixed
Added `validateExamEvaluationPayload` in `server/validation.ts` and invoked it at the start of `/api/agents/exam/evaluate` in `server.ts`, rejecting missing/malformed question arrays with HTTP `400` and clamping question points (`1..100`) and graded scores (`0..100`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends `POST /api/agents/exam/evaluate` with empty `questions: []` or negative/excessive points | Request passes auth middleware and enters handler (`server.ts:1069`) |
| 2 | Handler calls `validateExamEvaluationPayload(req.body)` (`server/validation.ts:458`) | Empty question arrays return `{ ok: false }` (`400`); out-of-bounds points clamp to `[1, 100]` |
| 3 | Agent grading normalizes final score in `examPrepAgent.ts` to `[0, 100]` | **Handled Safely** |

---

### 2. Unsafe Markdown Link URI Scheme
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URI Scheme in Rendered Markdown Links |
| Impact | Medium |
| Affected File | `src/utils/safeUrl.ts:3`, `src/components/ChatViewport.tsx:291` |
| Test Scenario | Markdown link payload `[click here](javascript:alert(1))` or `java\nscript:alert(1)` |

#### How It Was Fixed
Implemented `sanitizeMarkdownHref` and wired it into custom `a` element renderers inside both `ChatViewport.tsx` and `AgentViews.tsx` so only `http:`, `https:`, `mailto:`, `#`, and safe relative `/` links render interactive anchors.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Markdown text containing `[click](javascript:alert(1))` enters `MarkdownBody` (`ChatViewport.tsx`) | Custom `a` component intercepts `href` |
| 2 | `sanitizeMarkdownHref("javascript:alert(1)")` parses protocol (`src/utils/safeUrl.ts:22`) | Protocol `javascript:` is not in `SAFE_EXTERNAL_PROTOCOLS`, returning `null` |
| 3 | Component renders non-navigable `<span>{children}</span>` instead of `<a href>` | **Handled Safely** |

---

### 3. Rate-Limiter Bucket Exhaustion Under Sustained Distinct Users
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unbounded In-Memory Map Growth |
| Impact | Medium |
| Affected File | `server/supabaseAuthMiddleware.ts:255` |
| Test Scenario | Large volume of distinct `uid` entries accumulating past window expiry (`requestBuckets.size > 250`) |

#### How It Was Fixed
Added `pruneRateLimiterBuckets(now, maxBuckets)` to purge expired timestamps after 60 seconds and evict the oldest buckets whenever size exceeds `MAX_RATE_LIMIT_BUCKETS` (`2000`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `aiRateLimiter` receives request when `requestBuckets.size > 250` (`supabaseAuthMiddleware.ts:283`) | Calls `pruneRateLimiterBuckets(now)` |
| 2 | Expired entries (`now - t >= 60_000`) are deleted; excess keys trimmed down to `maxBuckets` | Map memory remains strictly bounded |
| 3 | Automated test (`server/supabaseAuthMiddleware.test.ts`) confirms expired keys clear to `0` and cap holds at `maxBuckets` | **Handled Safely** |
