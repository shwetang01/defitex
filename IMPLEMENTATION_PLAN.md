# RecruitFlow AI — Implementation Plan & Requirement Mapping

## 1. Assignment Research & Sources

Reviewed sources:
- Attached JD: `Agentic-AI-Full-Stack-Intern-JD.docx` (Defitex — Agentic AI Full Stack Developer Intern)
- Official Hiring Page: `https://hiring.defitex.in/#apply`

### Core Defitex Philosophy
> "Recruiters track candidates in messy spreadsheets: build the smallest working product that fixes that, in your own stack. AI coding tools are allowed. Small and understood beats large and borrowed."

---

## 2. Mandatory vs. Optional Requirements Mapping

### Mandatory Requirements (from JD & Hiring Page)

| # | Assignment Requirement | RecruitFlow AI Feature / Implementation | Phase |
|---|---|---|---|
| M1 | **CRUD App: Jobs & Candidates** — Create, view, update, delete, move candidates through hiring stages | Express REST API (`/api/jobs`, `/api/candidates`), Mongoose models with strict stage transition rules, React + TanStack Query + RHF UI (Jobs, Candidates, Pipeline board) | Phases 2–3 |
| M2 | **Messy CSV Import & Cleaning** — Load a deliberately messy CSV and clean it on purpose | `fixtures/messy-candidates.csv` + `csv-parse` pipeline (Upload → Parse → Normalize → Validate → Duplicate Detect → Preview → Confirm → Persist + Rejected CSV export with formula-injection protection) | Phase 4 |
| M3 | **Document Upload & Search** — Upload recruitment policy documents and search them | Knowledge Base supporting PDF (`unpdf`), DOCX (`mammoth`), TXT; paragraph/heading chunking with metadata; MongoDB text index + keyword relevance scoring | Phase 5 |
| M4 | **Agentic AI Chatbot with Tool Calling** — Answer from live data & uploaded docs (e.g. "who can join soon?") | `groq-sdk` native function calling (`llama-3.3-70b-versatile` configurable via env), Zod-validated typed tool registry (8 read-only tools + proposal tools), bounded agent loop | Phase 6 |
| M5 | **Grounded Citations & Honest Abstention** — Name sources and admit when info is missing | Backend-generated Source IDs from actual tool outputs, post-generation citation validator, clickable source cards, explicit "I couldn't find this information..." fallback | Phase 6 |
| M6 | **Safe Actions (Human-in-the-Loop)** — Propose updates, require explicit user confirmation, server enforces permissions | Proposal-only AI tools (`proposeCandidateStageChange`, `proposeCandidateNotesUpdate`) creating `PendingAction` records; UI approval/reject cards; `POST /api/actions/:id/approve` verifying auth, ownership, expiry, version, transition validity inside a MongoDB transaction | Phase 7 |
| M7 | **Tests, Clean Git History & Plain Explanations** | Vitest + Supertest + `MongoMemoryReplSet` unit/integration tests, phase-by-phase local commits, `README.md`, `docs/INTERVIEW_GUIDE.md` | Phases 1–10 |

### Optional / Interview-Readiness Enhancements

| # | Enhancement | Purpose | Phase |
|---|---|---|---|
| O1 | **Multi-role RBAC (`ADMIN`, `RECRUITER`, `VIEWER`)** | Demonstrates production-grade resource ownership across both manual REST and AI tools | Phase 2 |
| O2 | **Hiring Pipeline Board** | Visual column board with authorized stage transitions | Phase 3 |
| O3 | **Comprehensive Audit Log & History UI** | Full traceability for manual CRUD, CSV imports, and AI-proposed action executions | Phases 2–3, 7 |
| O4 | **OWASP AI Security Hardening & Adversarial Testing** | Prompt-injection defenses, data minimization (no PII leaks to LLM), rate limiting, CSRF/cookie security, safe Markdown rendering | Phase 8 |
| O5 | **AI Evaluation Suite (`fixtures/ai-eval-cases.json` + `docs/AI_EVALUATION.md`)** | Deterministic mocked LLM evaluation across 15+ scenarios + optional live Groq smoke test | Phase 9 |
| O6 | **Deployment Configuration (Vercel + Render + Atlas)** | Ready-to-deploy config with same-origin proxy support for HTTP-only cookies | Phase 10 |

---

## 3. Architecture & Technology Decisions

- **Monorepo**: npm workspaces (`client/`, `server/`, `shared/`) for shared TypeScript types, stage transition rules, and Zod validation schemas.
- **Backend**: Node.js 22, Express 4, TypeScript, Mongoose 8, Zod, `groq-sdk`, `jsonwebtoken` (HTTP-only cookies), `bcrypt`, `csv-parse`, `unpdf` (PDF), `mammoth` (DOCX), `multer`, `helmet`, `cors`, `express-rate-limit`.
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS + clean shadcn/ui-style accessible components, TanStack Query, React Hook Form, React Router.
- **Database**: MongoDB (with replica set support for atomic transactions on action approval; `MongoMemoryReplSet` in integration tests).
- **No unnecessary complexity**: No LangChain, LangGraph, Redis, Kubernetes, microservices, or external vector DB. Native tool calling + MongoDB text search + keyword relevance ranking.

---

## 4. Phase Execution Tracker

- [x] **Phase 0**: Research assignment, inspect workspace, verify tools, create `IMPLEMENTATION_PLAN.md`
- [x] **Phase 1**: Project setup and monorepo architecture
- [x] **Phase 2**: Database design, authentication, RBAC, and seed script
- [ ] **Phase 3**: Recruitment dashboard and CRUD UI
- [ ] **Phase 4**: Messy CSV import and data cleaning pipeline
- [ ] **Phase 5**: Document upload and RAG knowledge base
- [ ] **Phase 6**: Agentic AI chatbot with Groq native tool calling & citations
- [ ] **Phase 7**: Safe actions, pending actions, atomic approval & audit logging
- [ ] **Phase 8**: AI security and application hardening (OWASP)
- [ ] **Phase 9**: Automated unit/integration tests and AI evaluation suite
- [ ] **Phase 10**: Final UI review, deployment configs, README & Interview Guide
