# Muninn — System Architecture

## 1. Product Overview

Muninn is a personal research memory agent.

It combines:
- Persistent conversational memory.
- Semantic and keyword-based retrieval.
- Current web research.
- Temporal reasoning.
- Evidence-backed answer generation.

Its primary purpose is to connect what a user knew or researched in the past with what is true today.

## 2. High-Level Architecture

```mermaid
flowchart TD
    A[User] --> B[Next.js Chat Interface]
    B --> C[Chat API]
    C --> D[Agent Orchestrator]

    D --> E[Memory Retrieval]
    D --> F[Web Research]

    E --> G[(PostgreSQL + pgvector)]
    F --> H[Search Results and Evidence]

    G --> I[Context Assembly]
    H --> I

    I --> J[LLM Response Generation]
    J --> K[Citation and Answer Processing]
    K --> L[Persist Response]
    L --> B

    C --> M[Memory Extraction]
    M --> G
```

## 3. Technology Stack

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js App Router | Chat interface and conversation history |
| Language | TypeScript | Application development |
| Styling | Tailwind CSS | UI styling |
| Backend | Next.js Route Handlers | API endpoints |
| Database | Neon PostgreSQL | Persistent application data |
| ORM | Prisma | Database access and migrations |
| Vector Search | pgvector | Semantic memory retrieval |
| LLM | OpenAI API | Reasoning and answer generation |
| Web Research | OpenAI Responses API web search | Current information retrieval |

## 4. Core Application Components

### A. Chat Interface

Responsibilities:
- Create conversations.
- Display message history.
- Send user messages.
- Render AI responses.
- Display citations and research sources.
- Reopen previous conversations.

### B. Chat API

Responsibilities:
- Validate incoming requests.
- Load conversation history.
- Persist user messages.
- Start agent execution.
- Persist assistant responses.
- Return responses to the frontend.

### C. Agent Orchestrator

The central decision-making component.

Responsibilities:
- Understand the user's question.
- Decide whether historical memory is required.
- Decide whether current web research is required.
- Coordinate retrieval and research.
- Assemble relevant context.
- Generate the final answer.

The orchestrator should remain independent of individual retrieval and research implementations.

### D. Memory Extraction Engine

Responsibilities:
- Process conversations.
- Extract useful facts, decisions, preferences, goals, entities, and historical claims.
- Preserve links to original messages.
- Record timestamps.
- Detect duplicates and conflicting information.

Raw conversations remain the source of truth. Extracted memories are additional structured representations.

### E. Memory Retrieval Engine

Responsibilities:
- Search historical conversations and extracted memories.
- Perform semantic retrieval using embeddings.
- Perform keyword retrieval using PostgreSQL full-text search.
- Resolve relevant entities.
- Filter and rank results.
- Return source references and timestamps.

### F. Web Research Engine

Responsibilities:
- Search for current information.
- Prioritize official documentation, pricing pages, and changelogs.
- Extract relevant claims.
- Store evidence and source metadata.
- Preserve retrieval timestamps.
- Identify conflicting or incomplete evidence.

### G. Temporal Reasoning Engine

Responsibilities:
- Compare historical and current information.
- Track when facts were valid.
- Track when information was recorded.
- Identify changes over time.
- Preserve historical information.
- Explain what changed and what remained the same.

### H. Answer Generation Engine

Responsibilities:
- Combine historical memories and current evidence.
- Generate grounded responses.
- Cite relevant historical sources and web sources.
- Distinguish facts from assumptions.
- Communicate uncertainty.

## 5. Data Architecture

Initial database entities:

| Model | Purpose |
|---|---|
| User | User identity and ownership |
| Conversation | Persistent conversation metadata |
| Message | Original user and assistant messages |
| ResearchRun | Tracks research and agent execution |
| Source | Stores web evidence and citation metadata |

Future memory entities:

| Model | Purpose |
|---|---|
| Memory | Structured extracted information |
| MemoryEmbedding | Vector representation for retrieval |
| Entity | People, products, companies, technologies, and other referenced entities |
| MemoryRelation | Relationships between memories and entities |

The exact schema will evolve as implementation requirements become clearer.

## 6. Memory Architecture

Muninn must preserve two distinct layers.

**Layer 1 — Raw conversation history**

Contains:
- Original user messages.
- Original assistant responses.
- Timestamps.
- Conversation relationships.

**Layer 2 — Structured memory**

Contains:
- Facts.
- Preferences.
- Decisions.
- Goals.
- Entities.
- Historical claims.
- Relationships.
- Source references.
- Temporal metadata.

Why both layers?

Structured memories make retrieval efficient, while raw conversations preserve context and provide a reliable source for verification.

## 7. Temporal Data Model

Muninn must distinguish two timestamps:

- `validFrom` / `validTo`: When a fact was true in the real world.
- `recordedAt`: When Muninn learned or stored the information.

Example:

A SaaS product costs $20/month in January and changes to $25/month in March.

Muninn should preserve both claims:

| Claim | Valid period |
|---|---|
| Price: $20/month | January–February |
| Price: $25/month | March onward |

A new price must never silently overwrite the historical price.

## 8. Agent Execution Flow

For a question requiring historical and current research:

1. Receive the user question.
2. Load conversation context.
3. Classify the question.
4. Retrieve relevant historical memories.
5. Identify entities and historical claims.
6. Search the web for current evidence.
7. Compare historical and current claims.
8. Evaluate evidence quality.
9. Generate an answer.
10. Attach citations.
11. Persist the result.

Not every question requires every step. The orchestrator should invoke only the capabilities needed.

## 9. Engineering Principles

1. Modular monolith before microservices.
2. Preserve raw conversations.
3. Keep memory retrieval separate from web research.
4. Keep orchestration independent of providers.
5. Maintain source provenance.
6. Preserve historical facts rather than overwriting them.
7. Prefer deterministic, testable components where possible.
8. Avoid introducing unnecessary agent frameworks.
9. Measure retrieval quality and answer accuracy.
10. Build for reliability before adding complexity.

## 10. Initial Implementation Scope

The first implementation focuses on:

- Persistent chat.
- PostgreSQL and Prisma.
- OpenAI integration.
- Web search.
- Citation extraction.
- Conversation history.

Memory extraction, vector retrieval, and temporal reasoning will be implemented in later milestones.

**Current status:** Architecture defined; implementation is in Milestone 1.