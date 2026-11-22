# Muninn — Project Roadmap

## Product Vision

Muninn is a personal research memory agent that connects two capabilities:

1. **Long-term memory:** Recalls previous conversations, decisions, research, and their context.
2. **Current research:** Searches the web for up-to-date information and verifies whether previously discussed facts, prices, features, or recommendations have changed.

The goal is not to build another general-purpose chatbot. The goal is to build an agent that understands what you researched in the past and can determine what is different today.

## Core Example Use Cases

- "On Monday, we shortlisted five CRM tools for a 20-person sales team. Has any of them changed pricing or shipped something significant since?"
- "What did I ask you on November 3? Is your answer still correct today?"
- "Last Tuesday, I researched PostgreSQL hosting. Have any providers changed their pricing?"
- "What did we decide about our database architecture, and why?"

---

## Milestone 1 — Foundation & Persistent Chat

**Objective:** Establish the application foundation and build a working chat interface with persistent conversations and web research.

Tasks:
- [x] Initialize Next.js application with TypeScript and Tailwind CSS.
- [x] Initialize Git repository and `.gitignore`.
- [x] Configure Neon PostgreSQL.
- [x] Configure Prisma and apply initial migration.
- [ ] Finalize Prisma data models:
  - User
  - Conversation
  - Message
  - ResearchRun
  - Source
- [ ] Configure OpenAI SDK and environment variables.
- [ ] Implement chat API using the Responses API.
- [ ] Integrate web search.
- [ ] Extract and store citations and source metadata.
- [ ] Persist conversations and messages in PostgreSQL.
- [ ] Build the chat interface.
- [ ] Build conversation history and navigation.
- [ ] Verify conversations survive page refreshes.

**Acceptance criteria:**
- A user can create and reopen conversations.
- A user can send messages and receive AI responses.
- The agent can perform web searches.
- Responses display supporting sources.
- Messages and conversations persist in Neon.
- No API keys are exposed to the browser.

## Milestone 2 — Memory Extraction Engine

**Objective:** Convert conversation history into structured, reusable memories.

Tasks:
- Design memory categories:
  - Facts
  - Preferences
  - Decisions
  - Goals
  - Entities
  - Historical claims
- Extract memories from conversations.
- Preserve the original message as the source of each memory.
- Store timestamps and relevant context.
- Handle duplicate and conflicting memories.
- Build memory extraction background processing.

**Acceptance criteria:**
- Important information can be extracted from conversations.
- Each memory can be traced to its original source.
- Conflicting information does not silently overwrite history.

## Milestone 3 — Long-Term Memory & Retrieval Engine

**Objective:** Retrieve relevant memories from historical conversations.

Tasks:
- Enable pgvector.
- Generate embeddings for memory records.
- Implement PostgreSQL full-text search.
- Implement semantic similarity search.
- Combine keyword and vector retrieval.
- Add entity-aware retrieval.
- Add date-aware retrieval.
- Implement relevance ranking and reranking.

**Acceptance criteria:**
- The system retrieves relevant memories from old conversations.
- Retrieval works for exact terms and natural-language questions.
- Results include source references and timestamps.

## Milestone 4 — Agent Orchestration & Intelligence

**Objective:** Build the agent's decision-making and context assembly layer.

Tasks:
- Design the agent orchestration pipeline.
- Implement query classification.
- Determine when historical memory is needed.
- Determine when web research is needed.
- Retrieve relevant memories.
- Assemble context for the model.
- Implement tool selection and execution.
- Handle failures and retries.

**Acceptance criteria:**
- The agent can decide when to use memory, web search, or both.
- The orchestration logic is modular and testable.
- Memory retrieval and web search remain separate capabilities.

## Milestone 5 — Web Research & Evidence Engine

**Objective:** Research current information and collect reliable evidence.

Tasks:
- Integrate web search.
- Prioritize official pricing pages, documentation, and changelogs.
- Extract claims from retrieved sources.
- Store URLs, titles, retrieval timestamps, and publication dates when available.
- Associate evidence with relevant entities.
- Handle conflicting sources.
- Distinguish retrieved evidence from model-generated conclusions.

**Acceptance criteria:**
- Research results include traceable evidence.
- The system distinguishes official information from secondary sources.
- Unsupported claims are not presented as verified facts.

## Milestone 6 — Temporal Reasoning Engine

**Objective:** Understand how information changes over time.

Tasks:
- Model when a fact was valid.
- Model when the system learned that fact.
- Preserve historical claims.
- Compare historical and current information.
- Detect changes in pricing, features, and product capabilities.
- Identify unchanged information.
- Represent uncertainty when evidence is insufficient.

**Acceptance criteria:**
- The agent can compare historical and current claims.
- It can explain what changed and when, where evidence supports that conclusion.
- Historical information is not overwritten by newer information.

## Milestone 7 — Answer Generation & Citation System

**Objective:** Generate answers that connect historical context with current evidence.

Tasks:
- Design answer generation prompts.
- Include relevant historical memories.
- Include current research findings.
- Cite sources for current factual claims.
- Reference historical conversation sources.
- Explain changes and their significance.
- Handle missing or ambiguous context.
- Communicate uncertainty clearly.

**Acceptance criteria:**
- Answers distinguish historical information from current findings.
- Claims have appropriate source references.
- The agent does not invent historical conversations or changes.

## Milestone 8 — Production Hardening

**Objective:** Make the application reliable and secure.

Tasks:
- Add authentication and authorization.
- Add request validation.
- Add rate limiting.
- Secure API keys and environment variables.
- Add structured logging.
- Add error handling and retry policies.
- Add database indexes.
- Handle long-running research requests.
- Review data isolation and privacy.

**Acceptance criteria:**
- Users can only access their own data.
- Errors are handled gracefully.
- The system can recover from common API and database failures.

## Milestone 9 — Evaluation & Benchmarking

**Objective:** Measure whether the agent actually remembers and researches accurately.

Build a benchmark with at least 30 scenarios covering:

- Historical memory retrieval.
- Entity resolution.
- Current web research.
- Temporal change detection.
- Citation and evidence accuracy.
- Ambiguous questions and uncertainty.

Track:
- Recall@K
- Precision@K
- Entity resolution accuracy
- Factual accuracy
- Citation precision
- Change detection accuracy
- Latency
- Cost per query

**Acceptance criteria:**
- Each benchmark scenario has an expected outcome.
- Evaluation results are recorded.
- Major retrieval and reasoning failures are identified and addressed.

## Milestone 10 — Deployment & Submission

**Objective:** Deploy a stable, demonstrable product.

Tasks:
- Deploy the application.
- Configure production database and environment variables.
- Verify production migrations.
- Test the complete user journey.
- Prepare demo scenarios.
- Record a product demonstration.
- Write technical documentation.
- Create a one-page design document describing architecture and engineering decisions.

**Acceptance criteria:**
- The deployed application works end to end.
- The demonstration showcases historical memory and current research together.
- Documentation explains the system architecture and its trade-offs.

---

## Development Principles

1. Build a modular monolith first. Avoid premature microservices.
2. Preserve raw conversations; never rely exclusively on extracted memories.
3. Every important memory should have provenance.
4. Separate historical knowledge from current web evidence.
5. Treat temporal reasoning as a core capability, not an afterthought.
6. Prefer reliable retrieval and evidence over impressive but unsupported answers.
7. Complete and verify each milestone before moving to the next.

## Current Status

**Current milestone:** Milestone 1 — Foundation & Persistent Chat

**Immediate next task:** Finalize the Prisma schema for persistent conversations, messages, research runs, and sources.

**Rule:** Do not start the next milestone until the current milestone's acceptance criteria have been verified.