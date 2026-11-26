# Muninn — Memory System Design

**Status:** Proposed  
**Version:** 1.0  
**Purpose:** Engineering design for a reliable, temporally-aware conversational memory system.

## 1. Objective

Muninn is an AI research assistant that remembers information across conversations, retrieves relevant historical context, researches current information using web search, and answers questions with evidence.

The memory system must support:

- Long-term conversational memory.
- Structured extraction of facts, events, decisions, preferences and goals.
- Temporal reasoning and historical comparisons.
- Entity recognition and resolution.
- Memory updates without destroying historical information.
- Reliable retrieval with source provenance.
- Evaluation of memory extraction and retrieval quality.

**Core principle:** Conversation history is the original record. Extracted memories are structured interpretations of that history, not replacements for it.

## 2. Architectural overview

The system uses a modular monolith with independently testable components.

### Memory write pipeline

1. Receive and persist a conversation message.
2. Extract candidate memories from the message and relevant context.
3. Validate the extracted structure.
4. Resolve entities and temporal expressions.
5. Detect duplicates and potential conflicts.
6. Persist accepted memories with source references.
7. Record extraction status and errors for retries.

### Memory read pipeline

1. Understand the user's question.
2. Identify relevant entities, dates and topics.
3. Retrieve candidate memories using structured filters and text search.
4. Apply temporal and relevance filtering.
5. Rank the candidates.
6. Return memories with provenance and uncertainty information.

### Research and answer pipeline

1. Retrieve historical memories when relevant.
2. Determine whether external verification is necessary.
3. Use web search to retrieve current evidence.
4. Compare historical and current information.
5. Generate an answer grounded in retrieved evidence.
6. Include citations and communicate uncertainty.

## 3. Memory representation

Muninn will initially support five memory categories.

| Type | Description | Example |
|---|---|---|
| FACT | Information about a person, organization or subject | Team has 20 employees |
| EVENT | Something that happened | CRM tools shortlisted |
| DECISION | A choice or commitment | Selected Pipedrive |
| PREFERENCE | A stated preference | Prefers managed PostgreSQL |
| GOAL | An intended outcome | Wants to compare hosting costs |

Memories should be atomic wherever possible. A single record should represent one independently retrievable piece of information.

### Memory record

A memory should contain:

- Unique identifier.
- User identifier.
- Memory type.
- Structured content.
- Associated entities.
- Event time, if applicable.
- Validity period, if applicable.
- Original temporal expression.
- Confidence and verification status.
- Source message reference.
- Creation and update timestamps.
- Lifecycle status.

The initial implementation will use PostgreSQL as the source of truth.

## 4. Temporal reasoning

Temporal reasoning is a core requirement.

Muninn must distinguish three different concepts:

**Event time:** When something happened.

**Transaction time:** When Muninn learned or recorded the information.

**Validity time:** When a fact was considered true in the real world.

Example:

- November 16: User shortlisted HubSpot.
- November 18: User selected Pipedrive.
- November 23: User reconsidered HubSpot.

All three historical statements should remain available.

A newer statement must not automatically erase an older statement. The system must determine whether the statements represent a correction, a changed decision, a new event or separate facts.

Unknown dates must remain unknown. Muninn must not invent exact dates from ambiguous temporal expressions.

## 5. Entity resolution

Entities represent identifiable subjects such as:

- People.
- Companies.
- Products.
- Technologies.
- Organizations.
- Locations.

Different names may refer to the same entity.

Example:

- PostgreSQL
- Postgres
- PostgreSQL database

Muninn should eventually resolve these to a canonical entity while preserving the original text.

Entity resolution must account for ambiguity. Two products with similar names must not be merged without sufficient evidence.

For the initial version, entity extraction and normalization will be implemented without a dedicated graph database.

## 6. Provenance and trust

Every extracted memory must reference its originating message.

A memory must not lose its source when updated or superseded.

The system should distinguish:

- User-stated information.
- LLM-inferred information.
- Externally verified information.
- Information that remains uncertain.

An extraction confidence score is not proof of correctness.

When possible, extracted memories should include the supporting text span from the original message.

The original message remains immutable. Corrections should create new records or explicit lifecycle changes rather than silently modifying historical evidence.

## 7. Memory lifecycle

Memory operations will eventually support:

- ADD: Create a new memory.
- UPDATE: Correct or refine a memory.
- SUPERSEDE: Mark an older claim as replaced by a newer claim.
- DELETE: Remove a memory when explicitly required.
- IGNORE: Reject an unhelpful or unsupported candidate.

Deduplication must happen before inserting equivalent memories.

Extraction must be idempotent: processing the same source message more than once must not create duplicate memories.

Conflicting claims should be preserved until the system has enough evidence to determine their relationship.

## 8. Retrieval strategy

Muninn will use progressive retrieval.

### Initial retrieval

- User and conversation filters.
- Memory type filters.
- Entity matching.
- PostgreSQL full-text search.
- Temporal filters.

### Advanced retrieval

When the basic retrieval layer is evaluated and working, introduce:

- Embedding generation.
- pgvector similarity search.
- Hybrid keyword and semantic retrieval.
- Result reranking.
- Entity-aware retrieval.
- Temporal relevance scoring.

Vector similarity alone must never determine whether a historical fact is current or valid.

Retrieved memories must include source references and temporal metadata so the answer generator can reason about them.

## 9. Web research integration

Memory retrieval and web research are separate capabilities.

Memory provides historical user context.

Web search provides external evidence about the current world.

For questions involving changes over time, Muninn should:

1. Retrieve the historical information.
2. Identify the entities and historical date.
3. Search for current information.
4. Compare historical and current evidence.
5. Distinguish confirmed changes from unavailable or unverified information.
6. Cite external sources.

A remembered claim must not be treated as current merely because it exists in memory.

## 10. Reliability and failure handling

The system must account for:

- Invalid model output.
- Missing or ambiguous dates.
- Duplicate extraction attempts.
- Conflicting memories.
- Database failures.
- LLM timeouts.
- Partial extraction failures.
- Retrieval returning irrelevant memories.
- Insufficient evidence.

Memory extraction should be independently retryable.

A failure in memory extraction must not delete or invalidate the original conversation message.

The LLM is an untrusted extraction component. Structured output must be validated before persistence.

## 11. Evaluation strategy

Muninn will use a custom benchmark inspired by LongMemEval.

Evaluation categories:

| Category | Evaluation |
|---|---|
| Information extraction | Did the system extract the correct information? |
| Multi-session recall | Can it retrieve information from earlier conversations? |
| Temporal reasoning | Can it distinguish past and current facts? |
| Knowledge updates | Can it handle corrections and changed decisions? |
| Entity resolution | Can it connect aliases correctly? |
| Retrieval relevance | Are the retrieved memories useful? |
| Abstention | Does it admit when information is missing? |
| Provenance | Can it identify the original source? |
| Web research | Can it verify current claims with evidence? |

Evaluation should use fixed questions and expected answers. Changes to extraction and retrieval must be tested against the same dataset to measure improvements.

Important metrics include:

- Extraction precision and recall.
- Retrieval precision and recall.
- Answer correctness.
- Temporal accuracy.
- Citation support.
- Abstention quality.
- Latency and token consumption.

## 12. Technology choices

| Layer | Technology |
|---|---|
| Application | TypeScript modular monolith |
| Framework | Next.js |
| Database | PostgreSQL (Neon) |
| ORM | Prisma |
| Initial LLM | Ollama / Qwen3 |
| Structured validation | Zod |
| Full-text search | PostgreSQL |
| Semantic search | pgvector (planned) |
| Web research | External web search tool |
| Evaluation | Custom benchmark inspired by LongMemEval |

A dedicated graph database, distributed microservices and multi-agent orchestration are intentionally excluded from the initial scope.

## 13. Implementation roadmap

### Phase 1 — Structured memory foundation
- Define Prisma memory schema.
- Implement memory types and validation.
- Establish source-message provenance.
- Store extracted memories.

### Phase 2 — Extraction engine
- Build extraction interface.
- Extract facts, events, decisions, preferences and goals.
- Parse temporal expressions.
- Validate model output.
- Add extraction tests.

### Phase 3 — Memory lifecycle
- Deduplication.
- Idempotency.
- Conflict detection.
- Superseding and correction handling.
- Retry support.

### Phase 4 — Retrieval engine
- Structured retrieval.
- Entity and date filtering.
- Full-text search.
- Relevance ranking.
- Source-aware results.

### Phase 5 — Advanced retrieval and research
- Embeddings and pgvector.
- Hybrid retrieval.
- Reranking.
- Web search integration.
- Historical versus current comparisons.

### Phase 6 — Evaluation and hardening
- Build a fixed benchmark dataset.
- Evaluate extraction and retrieval.
- Measure temporal reasoning.
- Test failure and retry behavior.
- Optimize latency and model usage.

## 14. Known limitations and trade-offs

The initial architecture has several limitations:

1. Small local models may produce inaccurate or incomplete memories.
2. Temporal expression resolution can be ambiguous.
3. Entity resolution can incorrectly merge similar names.
4. Hybrid retrieval requires tuning and evaluation.
5. Confidence scores are not calibrated probabilities.
6. A relational memory model may become limiting for complex relationship queries.
7. External search quality and source availability can affect answer accuracy.

These limitations will be addressed incrementally based on measured failures rather than adding infrastructure prematurely.

## 15. Design principles

The following principles guide all future implementation decisions:

1. Preserve original conversation evidence.
2. Store atomic, independently retrievable memories.
3. Preserve historical information.
4. Track event time separately from recording time.
5. Maintain source provenance.
6. Validate all model-generated structured data.
7. Make extraction idempotent and retryable.
8. Separate historical memory from current external knowledge.
9. Prefer measurable retrieval quality over architectural complexity.
10. Never sacrifice factual correctness for confident-sounding answers.

---

**Final architectural direction**

Muninn will use a structured, temporal, provenance-aware memory system built on PostgreSQL, with independent extraction and retrieval pipelines.

The system will evolve through evaluation-driven improvements. Its success will be measured by how accurately it remembers, retrieves, verifies and reasons about information across time—not by the number of technologies or components it uses.