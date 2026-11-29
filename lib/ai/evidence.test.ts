
import assert from "node:assert/strict";
import test from "node:test";

import { MessageRole, MemoryType } from "@prisma/client";

import { formatRetrievedEvidence } from "./evidence";
import type { RetrievedEvidence } from "@/lib/retrieval/types";

test("formats memories, conversations, and web results with references", () => {
  const evidence = {
    understanding: {
      originalQuery: "What changed?",
      searchTerms: ["changed"],
      entities: [],
      intent: "GENERAL_SEARCH",
      temporalConstraint: null,
      requiredSources: {
        memories: false,
        conversations: false,
        web: true,
      },
    },
    memories: [
      {
        id: "memory-1",
        type: MemoryType.DECISION,
        content: "The user chose PostgreSQL.",
        sourceQuote: "I chose PostgreSQL.",
        temporalText: null,
        occurredAt: null,
        validFrom: null,
        validTo: null,
        confidence: 0.95,
        sourceMessageId: "message-1",
        sourceMessage: {
          id: "message-1",
          role: MessageRole.USER,
          content: "I chose PostgreSQL.",
          createdAt: new Date("2026-11-28T08:00:00.000Z"),
        },
        createdAt: new Date("2026-11-28T08:00:00.000Z"),
        score: 1,
      },
    ],
    matchedMessages: [],
    conversationContext: [
      {
        id: "conversation-1",
        role: MessageRole.USER,
        content: "We chose PostgreSQL last week.",
        createdAt: new Date("2026-11-27T08:00:00.000Z"),
        conversationId: "conversation-1",
      },
    ],
    webResults: [
      {
        title: "PostgreSQL Release Notes",
        url: "https://www.postgresql.org/docs/current/release.html",
        content: "New PostgreSQL release information.",
        score: 0.92,
        publishedDate: "2026-11-27",
      },
    ],
    webSearchStatus: "SUCCESS",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);

  assert.equal(payload.memories.length, 1);
  assert.equal(payload.conversations.length, 1);
  assert.equal(payload.webResults.length, 1);
  assert.equal(payload.memories[0].sourceMessage.id, "message-1");
  assert.equal(payload.memories[0].sourceMessage.role, "USER");
  assert.equal(
    payload.memories[0].sourceMessage.content,
    "I chose PostgreSQL."
  );
  assert.equal(
    payload.memories[0].sourceMessage.createdAt,
    "2026-11-28T08:00:00.000Z"
  );
  assert.deepEqual(
    result.references.map((reference) => reference.id),
    ["M1", "C1", "W1"]
  );

  assert.equal(result.references[2].url, evidence.webResults[0].url);
});

test("preserves failed web search status", () => {
  const evidence = {
    understanding: {
      originalQuery: "Latest PostgreSQL release?",
      searchTerms: ["postgresql", "release"],
      entities: ["PostgreSQL"],
      intent: "FACT_LOOKUP",
      temporalConstraint: null,
      requiredSources: {
        memories: false,
        conversations: false,
        web: true,
      },
    },
    memories: [],
    matchedMessages: [],
    conversationContext: [],
    webResults: [],
    webSearchStatus: "FAILED",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);

  assert.equal(payload.searchStatus, "FAILED");
  assert.equal(payload.webResults.length, 0);
  assert.equal(result.references.length, 0);
});
