# RecruitFlow AI

An intelligent Applicant Tracking System (ATS) built with **React, TypeScript, Express, MongoDB, and native Groq tool calling** for the Defitex Agentic AI Full Stack Developer Intern assignment.

---

## Overview & Problem Statement

Recruiters frequently track candidates across messy spreadsheets and disconnected policy documents. **RecruitFlow AI** solves this with three cohesive pillars:

1. **Structured Recruitment CRUD & Messy CSV Cleaning**: Full job & candidate lifecycle management with strict hiring-stage rules and a multi-stage CSV import pipeline (Parse → Normalize → Validate → Duplicate Detect → Preview → Confirm) that cleans messy spreadsheets without silently inventing missing values or overwriting existing records.
2. **Grounded Agentic AI & Policy RAG**: An assistant powered by Groq's native function calling (`groq-sdk`) that queries live MongoDB records and searches uploaded recruitment policies (PDF, DOCX, TXT), returns clickable verified source citations, and explicitly admits when information is missing.
3. **Human-in-the-Loop Safe Actions**: The AI assistant never modifies recruitment data directly. Instead, it proposes stage or notes updates as `PendingAction` records that require explicit confirmation via the UI approval endpoint, executed atomically inside a MongoDB transaction with optimistic concurrency control, payload integrity hashing, RBAC enforcement, and audit logging.

---

## Features

- **Role-Based Access Control (`ADMIN`, `RECRUITER`, `VIEWER`)**: Enforced identically across REST endpoints and AI tool handlers using HTTP-only JWT cookies and live DB user lookups.
- **9 Workspace Screens**:
  - Login (with dev-only quick-fill demo accounts)
  - Overview Dashboard (live MongoDB counts & stage distribution)
  - Jobs (create, edit, search/filter, candidate counts, unsafe deletion protection)
  - Candidates (search, filter by job/stage/notice period, pagination, slide-over detail panel)
  - Hiring Pipeline (6-column stage board with quick transitions & drag-and-drop)
  - Messy CSV Import (upload or load `fixtures/messy-candidates.csv`, side-by-side original vs normalized preview, rejected rows CSV export with formula-injection protection)
  - Knowledge Base (PDF/DOCX/TXT upload, scanned-PDF detection, chunk inspector, search tester, demo policy loader)
  - AI Assistant (native tool calling, clickable source inspector, safe-action approval/rejection cards)
  - Audit History (filterable immutable event trail)

---

## Architecture Diagram

```mermaid
flowchart LR
    UI["React + Vite + Tailwind UI"] -->|"/api/* (HTTP-only Cookie)"| API["Express 4 REST API + Middleware"]
    API -->|"Auth / CRUD / CSV / Docs"| Services["Domain Services + RBAC"]
    Services -->|"Mongoose 8 + Transactions"| DB[("MongoDB Replica Set / Atlas")]
    API -->|"POST /api/chat"| Agent["Bounded Agent Loop"]
    Agent -->|"Function Calling"| Groq["Groq SDK (llama-3.3-70b-versatile)"]
    Agent -->|"Zod-Validated Allowlisted Tools"| Services
    Agent -->|"Propose Only"| Pending["PendingAction Collection"]
    UI -->|"POST /api/actions/:id/approve"| Tx["Atomic MongoDB Transaction"]
    Tx --> DB
```

---

## Technology Stack

- **Frontend**: React 19, Vite 7, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Lucide Icons
- **Backend**: Node.js 22, Express 4, TypeScript, Mongoose 8, Zod, Groq SDK (`groq-sdk`), JWT (`jsonwebtoken`) + `bcrypt`, `csv-parse`, `unpdf` (PDF), `mammoth` (DOCX), `multer` 2.x, `helmet`, `cors`, `express-rate-limit`
- **Shared**: `@recruitflow/shared` workspace for stage transition rules, enums, and API response types
- **Testing & Quality**: Vitest, Supertest, `mongodb-memory-server` (`MongoMemoryReplSet`), ESLint, Prettier

---

## Local Setup Instructions

### Prerequisites
- Node.js 20+ (tested on v22.14.0)
- MongoDB 7/8 **configured as a replica set** (or MongoDB Atlas connection string), because `POST /api/actions/:id/approve` uses MongoDB transactions (`session.withTransaction`).
- A Groq API key (`GROQ_API_KEY`) for live AI chat (automated tests run deterministically with mocked LLM providers without requiring an API key).

### 1. Install Dependencies
```bash
npm install
npm run build --workspace=shared
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root:
```bash
cp .env.example .env
```
Update `MONGODB_URI`, `JWT_SECRET`, and `GROQ_API_KEY`.

### 3. Start Local MongoDB Replica Set (if running MongoDB locally)
```bash
mongod --replSet rs0 --dbpath <your-data-dir>
# In another shell (once):
mongosh --eval "rs.initiate()"
```

### 4. Seed Demo Data (Development Only)
```bash
npm run seed
```
This creates demo accounts, sample jobs, synthetic candidates, and loads the fictional `fixtures/demo-recruitment-policy.txt` policy.

### 5. Run Development Servers
```bash
npm run dev
```
- Frontend: `http://localhost:5173` (proxies `/api` to `http://localhost:4000`)
- Backend: `http://localhost:4000`
- Health check: `GET http://localhost:4000/api/health`

---

## Demo Accounts & Permissions

> Development-only credentials created by `npm run seed`. Password for all demo accounts: `Password123!`

| Role | Email | Permissions |
|---|---|---|
| `ADMIN` | `admin@recruitflow.demo` | Manage all users, jobs, candidates, CSV imports, policy documents, AI actions, and audit logs |
| `RECRUITER` | `recruiter@recruitflow.demo` | Read/modify assigned jobs & candidates, import CSVs into assigned jobs, upload policies, propose & approve own AI actions |
| `RECRUITER` | `recruiter2@recruitflow.demo` | Isolated second recruiter account for demonstrating resource-ownership enforcement |
| `VIEWER` | `viewer@recruitflow.demo` | Read-only access to permitted jobs, candidates, policy documents, and audit logs; blocked from all mutations & AI action approvals |

---

## API Documentation

All responses use `{ success: true, data, meta? }` or `{ success: false, error: { code, message, details? } }`.

| Endpoint | Method | Auth / Role | Purpose |
|---|---|---|---|
| `/api/health` | `GET` | Public | Server & MongoDB connection health |
| `/api/auth/login` | `POST` | Public (Rate-limited) | Verify password, issue HTTP-only JWT cookie |
| `/api/auth/logout` | `POST` | Authenticated | Clear auth cookie & log event |
| `/api/auth/me` | `GET` | Authenticated | Return current user loaded from MongoDB |
| `/api/users` | `GET`, `POST` | Auth / `ADMIN` | List users / create user (`ADMIN` only) |
| `/api/dashboard` | `GET` | Authenticated | Live metrics & stage distribution |
| `/api/jobs` | `GET`, `POST` | Auth / Write roles | List scoped jobs / create job |
| `/api/jobs/:id` | `GET`, `PATCH`, `DELETE` | Auth / Owner or Admin | View, update, or safely delete job (blocked if linked candidates exist) |
| `/api/candidates` | `GET`, `POST` | Auth / Write roles | Search, filter, paginate, or create candidate |
| `/api/candidates/:id` | `GET`, `PATCH`, `DELETE` | Auth / Owner or Admin | View, update (with version check), or delete candidate |
| `/api/candidates/:id/stage` | `PATCH` | Owner or Admin | Validate & apply hiring-stage transition |
| `/api/import/csv/sample` | `GET` | Write roles | Load `fixtures/messy-candidates.csv` |
| `/api/import/csv/preview` | `POST` | Write roles | Parse, normalize, validate & preview CSV without DB writes |
| `/api/import/csv/confirm` | `POST` | Write roles | Persist validated non-duplicate rows |
| `/api/import/csv/export-rejected` | `POST` | Write roles | Download rejected rows CSV (formula-injection escaped) |
| `/api/documents` | `GET` | Authenticated | List accessible policy documents |
| `/api/documents/search` | `GET` | Authenticated | Search policy chunks (`?q=...`) |
| `/api/documents/upload` | `POST` | Write roles | Upload PDF, DOCX, or TXT policy (max 5 MB) |
| `/api/documents/load-demo` | `POST` | Write roles | Load fictional demo recruitment policy |
| `/api/documents/:id` | `GET`, `DELETE` | Auth / Uploader or Admin | Inspect chunks or delete document + chunks |
| `/api/chat` | `POST` | Authenticated (Rate-limited) | Run bounded Groq tool-calling agent |
| `/api/actions` | `GET` | Authenticated | List user's pending/recent actions |
| `/api/actions/:id` | `GET` | Owner or Admin | Inspect pending action details |
| `/api/actions/:id/approve` | `POST` | Requesting user | Atomically approve & apply pending action |
| `/api/actions/:id/reject` | `POST` | Requesting user | Reject pending action |
| `/api/audit` | `GET` | Authenticated | Paginated audit trail |

---

## CSV Import & Cleaning Rules

- **Header Mapping**: Synonym mapping handles varied headers (`Candidate Name`, `E-Mail`, `Phone No.`, `Job Title`, `Exp (Years)`, `Notice Period`, `Current Stage`).
- **Notice-Period Normalization**:
  - `"Immediate"` / `"0 days"` → `0`
  - `"15 days"` / `"15"` → `15`
  - `"2 weeks"` → `14` (`1 week = 7 days`)
  - `"1 month"` / `"2 months"` → `30` / `60` (**Documented assumption: `1 month = 30 days`**)
  - Blank / `"unknown"` / `"N/A"` → `null` (never invented)
- **Duplicate Policy**: `(normalizedEmail, jobId)` enforced in both the preview pipeline and a unique MongoDB compound index (`{ email: 1, jobId: 1 }`). Existing DB records are never silently overwritten.
- **CSV Export Safety**: Cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` on export to neutralize spreadsheet formula injection.

---

## AI Tool-Calling, Retrieval & Safe Actions

1. **Tool Registry**: 8 read-only tools (`searchCandidates`, `getCandidateDetails`, `getCandidatesByNoticePeriod`, `getCandidatesByStage`, `listJobs`, `getJobDetails`, `getRecruitmentStats`, `searchPolicyDocuments`) + 2 proposal-only tools (`proposeCandidateStageChange`, `proposeCandidateNotesUpdate`). No direct update/delete/arbitrary query tools exist.
2. **Data Minimization**: Candidate emails and phone numbers are stripped before tool outputs are sent to Groq.
3. **Document Retrieval & Citations**: Policy documents are chunked by headings and paragraphs (~750 chars with ~100 char overlap), indexed with a MongoDB text index, ranked using `$text` score + keyword overlap, and wrapped in `<untrusted_document_excerpt>` tags. Real PDF page numbers are retained; DOCX/TXT store `pageNumber: null`. Backend `sourceId`s are validated post-generation so fabricated citations are stripped.
4. **Safe Action Execution**: `POST /api/actions/:id/approve` ignores request body overrides, verifies JWT identity from DB, ownership, `PENDING` status, 15-minute expiry, SHA-256 `payloadHash`, optimistic candidate `version`, and `isValidStageTransition`, then executes candidate update + action status update + `AuditLog` inside `session.withTransaction()`.

---

## Security Decisions (OWASP)

- HTTP-only JWT cookies (`rf_token`) + server-side DB user reload on every request.
- `bcrypt` password hashing (12 rounds in dev/prod).
- Global `mongoose.set('sanitizeFilter', true)` + middleware rejecting `$`-prefixed or dotted request keys (`rejectUnsafeMongoKeys`).
- Strict CORS + `verifyCsrfOrigin` rejecting cross-origin mutating requests (`403`).
- `helmet` CSP headers + `express-rate-limit` on `/api/auth/login`, `/api/chat`, and `/api/actions`.
- React JSX text rendering (`SafeFormattedText`) with zero `dangerouslySetInnerHTML`.

---

## Tests & Verification Results

### Commands
```bash
npm run typecheck
npm run lint
npm run build
npm test
npm run eval:live --workspace=server   # Requires GROQ_API_KEY
```

### Observed Results
- **Unit & Integration Suite (`npm test`)**: **10 test files, 28 tests passed** (`health`, `auth.rbac`, `recruitment.crud`, `csvImport.unit`, `csvImport.integration`, `documents.rag`, `agent.tools`, `safeActions.hitl`, `security.hardening`, `aiEvaluation`).
- **AI Evaluation Suite**: **16 / 16 deterministic cases passed** (`fixtures/ai-eval-cases.json`). See [`docs/AI_EVALUATION.md`](docs/AI_EVALUATION.md).
- **Live Groq Smoke Test (`eval:live`)**: **Skipped** locally because `GROQ_API_KEY` is not set in the local environment.

---

## Deployment Configuration

- **Frontend (Vercel)**: `client/vercel.json` includes a `/api/:path*` rewrite proxy so frontend requests and HTTP-only cookies stay same-origin (update the Render backend URL before deploying).
- **Backend (Render)**: `render.yaml` defines the Node web service build, start command, `/api/health` check, and required environment variables.
- **Database**: MongoDB Atlas (M0+ replica set supports transactions out of the box).

---

## Known Limitations & Future Improvements

- **Keyword/Text RAG**: Uses MongoDB text search + keyword overlap rather than vector embeddings; semantic synonyms without shared terms can have lower recall.
- **Scanned PDFs**: PDFs without embedded text layers are rejected cleanly (OCR not included).
- **In-Memory CSV Preview Cache**: Pending CSV previews are stored in server memory with a 30-minute TTL (single-instance); for multi-instance horizontal scaling, store previews in MongoDB with a TTL index.
- **Live Screenshots**: Deployment and live Groq smoke evaluation require your Atlas/Render/Vercel accounts and `GROQ_API_KEY`.
