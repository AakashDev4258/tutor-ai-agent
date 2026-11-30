# Tutor AI Agent – Security Specification

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every student-owned document (`users`, `preferences`, `learningProfile`, `conversations`, `messages`, `feedback`, `projects`, `artifacts`, `codeSnippets`, `assessments`, `studyPlans`, `examAttempts`, `progress`) belongs exclusively to `request.auth.uid` with verified email (`request.auth.token.email_verified == true` for writes). Cross-user reads, list queries, updates, or deletes are denied.
2. **Relational Integrity**: Every `messages` document must reference an existing `conversations/{conversationId}` document owned by the same `request.auth.uid`.
3. **Immutable Ownership & Creation Timestamps**: `userId` and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **Payload Boundaries**: All string fields enforce explicit `.size()` upper bounds, all arrays enforce `.size()` bounds (`diagrams <= 6`, `referenceImages <= 6`, `attachments <= 10`), and all document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars).
5. **No Shadow Fields**: Both `create` (`hasAll` + `hasOnly`) and `update` (`affectedKeys().hasOnly`) reject unapproved fields.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read on `/conversations/{id}` (`request.auth == null`).
2. Cross-tenant `get` on `/users/victimUid` by `attackerUid`.
3. Cross-tenant `list` on `/conversations` without `where('userId', '==', auth.uid)`.
4. Spoofed `userId` on `/conversations` create (`userId: 'victimUid'` by `attackerUid`).
5. Shadow field injection on `/users/{uid}` create (`{ ...validUser, isAdmin: true }`).
6. Orphaned message injection on `/messages/{id}` referencing a `conversationId` owned by another user.
7. Client-forged timestamp on `/conversations` create (`createdAt: Timestamp(2020-01-01)` instead of `request.time`).
8. Mutating `userId` or `createdAt` on `/conversations` update.
9. Oversized ID injection on `/projects/{1500_char_id}` (`isValidId` failure).
10. Oversized content string (> 50KB) or unbounded `diagrams`/`referenceImages` (> 6 items) in `/messages` create.
11. Cross-tenant write to `/studyPlans/{id}` owned by another student.
12. Unverified email (`email_verified == false`) write attempt to `/feedback/{id}` or `/users/{uid}`.
