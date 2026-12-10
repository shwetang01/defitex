# RecruitFlow AI — Interview Explanation Guide

Plain-language explanations of every architectural and security decision in RecruitFlow AI.

---

## 1. Why MERN and TypeScript?
- **MERN + TypeScript** keeps the entire project in one language (`TypeScript`) across `shared/`, `server/`, and `client/`.
- Sharing enums and stage transition rules in `@recruitflow/shared` guarantees the React pipeline UI, Express REST APIs, and AI tools enforce the exact same allowed stage transitions without drift.
- Zod gives us runtime validation on HTTP payloads, CSV rows, environment variables, and AI tool arguments alongside static TypeScript types.

## 2. Why MongoDB?
- Recruitment records (`Candidate`, `Job`, `DocumentChunk`, `PendingAction`, `AuditLog`) map naturally to MongoDB documents: skills arrays, flexible `previousValue`/`newValue` diffs in audit logs and pending actions, and built-in `$text` indexing for lightweight policy search without provisioning a separate vector database.
- Using a MongoDB replica set (Atlas in production, `MongoMemoryReplSet` in tests) lets us run multi-document ACID transactions when approving AI actions.

## 3. Why native tool calling instead of LangChain?
- Defitex values small, well-understood software over heavy frameworks.
- With `groq-sdk` directly, our agent loop is ~110 lines of readable TypeScript (`server/src/agent/agent.service.ts`). We control the exact JSON schemas, Zod argument validation, iteration limits, error handling, PII redaction, and source citation tracking without hidden framework abstractions or version churn.

## 4. How does the AI query live data?
- The AI never guesses from static prompts or stale chat history. Instead, the backend exposes 8 allowlisted read-only tools (`searchCandidates`, `getCandidatesByNoticePeriod`, `getCandidatesByStage`, `listJobs`, `getJobDetails`, `getRecruitmentStats`, `getCandidateDetails`, `searchPolicyDocuments`).
- Whenever a user asks a question, the model emits structured function calls, the backend validates arguments with Zod, applies the authenticated user's MongoDB scope filter, and returns fresh results back to the model.

## 5. How does document retrieval work?
- Uploaded `.pdf` (`unpdf`), `.docx` (`mammoth`), and `.txt` files are validated by magic bytes, extension, and size (max 5 MB). Scanned PDFs with no extractable text are explicitly rejected.
- Text is split along headings and paragraphs (~750 chars with ~100 char overlap), preserving real `pageNumber`s for PDFs and `null` for DOCX/TXT.
- Chunks are indexed in MongoDB with a weighted `$text` index (`heading`, `documentName`, `content`) and ranked by combining MongoDB `textScore` with query keyword overlap, filtering out low-relevance chunks before sending excerpts to the LLM.

## 6. How do citations prevent unsupported answers?
- Every backend tool generates deterministic `sourceId`s (`cand:<id>`, `job:<id>`, `stat:overview`, `doc:<id>:c<i>`) and stores the full source metadata in a per-turn map on the server.
- After the model generates its reply, `validateAndBuildCitations()` verifies every `[sourceId]` referenced by the model against the server-side map and strips any fabricated IDs. The UI renders clickable source cards directly from the validated backend metadata.

## 7. How does the agent handle hallucinations?
- **Tool-first grounding**: The system prompt forbids answering from memory.
- **Honest abstention**: If retrieval returns no relevant evidence, the agent is instructed to reply `"I couldn't find this information in the recruitment records or uploaded policies."`
- **Ambiguity checks**: If two candidates match a name (e.g., two "Alex" records), tools return `ambiguous: true` with options so the assistant asks for clarification instead of guessing.
- **No fabricated page numbers**: Formats without pages (`DOCX`, `TXT`) explicitly store `pageNumber: null`.

## 8. Why can't the AI directly modify the database?
- LLMs are probabilistic and vulnerable to ambiguity, misinterpretation, and prompt injection.
- Therefore, the tool registry contains **zero** direct write or delete tools. Mutating requests can only call `proposeCandidateStageChange` or `proposeCandidateNotesUpdate`, which create a `PendingAction` record while leaving the candidate untouched until a human clicks **Approve** in the UI.

## 9. How are permissions enforced?
- Permissions (`ADMIN`, `RECRUITER`, `VIEWER`) are enforced in shared backend services (`authorization.service.ts`), never in the prompt or frontend alone.
- `requireAuth` verifies the HTTP-only JWT cookie and reloads the user's current role from MongoDB on every request.
- Both REST controllers and AI tools apply `buildCandidateScopeFilter(user)` and `assertCanModifyRecord(user, record.assignedRecruiterId)`. Even if a compromised LLM emits a tool call targeting another recruiter's candidate or acting for a `VIEWER`, the backend rejects it with `403 FORBIDDEN`.

## 10. How do you prevent duplicate approvals?
- Every `PendingAction` has a unique `actionId`, a 15-minute `expiresAt`, a SHA-256 `payloadHash`, and a snapshot of `candidateVersion`.
- `POST /api/actions/:id/approve` runs inside a MongoDB transaction (`session.withTransaction()`):
  1. Atomically claims the action using `findOneAndUpdate({ actionId, status: 'PENDING', executedAt: null }, { $set: { status: 'APPROVED', executedAt: now } })`. Concurrent requests hit a `409` conflict.
  2. Verifies ownership, expiry, `payloadHash`, `candidateVersion`, and `isValidStageTransition`.
  3. Updates the candidate (`version + 1`) and writes an `AuditLog` in the same transaction. If any step fails, the entire transaction rolls back.

## 11. How do you handle messy CSV records?
- `csvImport.service.ts` parses with `csv-parse`, maps inconsistent column synonyms, normalizes whitespace/casing/skills/stages, converts notice periods (`1 month = 30 days`, `1 week = 7 days`, `"Immediate" = 0`), keeps unknown optional fields as `null` instead of guessing, rejects invalid required fields with row-specific explanations, detects both intra-CSV and DB `(email, jobId)` duplicates without overwriting existing records, previews everything before any DB write, and escapes formula-injection characters (`=`, `+`, `-`, `@`) on rejected-row CSV exports.

## 12. How would you scale the system?
- Move the short-lived CSV preview store from server memory to a MongoDB collection with a TTL index so multiple backend instances stay stateless.
- Add pagination/cursoring on audit logs and job candidate counts, and optionally add vector embeddings alongside MongoDB text search if policy libraries grow to hundreds of documents.
- Offload large document/CSV parsing to a background job worker if file limits increase beyond 5 MB.

## 13. What limitations remain?
- Retrieval relies on MongoDB full-text + keyword matching rather than dense vector embeddings.
- Scanned image-only PDFs without embedded text require OCR and are currently rejected cleanly.
- Live Groq smoke evaluation requires setting `GROQ_API_KEY`; automated CI tests use deterministic mocked tool-calling responses.
