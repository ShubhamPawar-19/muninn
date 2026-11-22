# Muninn — Development Progress

## Project Status

**Project:** Muninn  
**Current milestone:** Milestone 1 — Foundation & Persistent Chat  
**Overall status:** In progress

## Completed

### Project Foundation
- [x] Created Next.js application with TypeScript.
- [x] Initialized Git repository.
- [x] Configured `.gitignore`.
- [x] Created Neon PostgreSQL database.
- [x] Installed and configured Prisma 6.16.2.
- [x] Configured database environment variables.
- [x] Validated Prisma schema.
- [x] Applied initial database migration.
- [x] Generated Prisma Client.

### Documentation
- [x] Created `ROADMAP.md`.
- [x] Created `ARCHITECTURE.md`.
- [ ] Create `PROGRESS.md` — this document.

## Current Work

### Milestone 1 — Foundation & Persistent Chat

**Next task: Finalize Prisma data models.**

Planned models:
- User
- Conversation
- Message
- ResearchRun
- Source

## Upcoming Tasks

1. Finalize database schema.
2. Apply and verify the schema migration.
3. Configure OpenAI SDK.
4. Implement the chat API.
5. Integrate web search.
6. Extract citations.
7. Persist messages and research results.
8. Build the chat interface.
9. Implement conversation history.
10. Verify the complete chat workflow.

## Engineering Decisions

| Decision | Current choice |
|---|---|
| Application architecture | Modular monolith |
| Framework | Next.js |
| Language | TypeScript |
| Database | Neon PostgreSQL |
| ORM | Prisma 6.16.2 |
| LLM provider | OpenAI |
| Web research | OpenAI Responses API web search |
| Vector search | pgvector (planned) |

## Development Log

### 22 November 2026
- Initialized Muninn project foundation.
- Configured Neon PostgreSQL and Prisma.
- Created and applied initial database migration.
- Started project roadmap and architecture documentation.

## Rules for Updating This File

- Mark a task complete only after verifying it.
- Record significant technical decisions.
- Record blockers and their resolutions.
- Update progress after completing each meaningful implementation task.
- Keep this file consistent with the actual codebase.