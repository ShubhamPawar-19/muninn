
import assert from "node:assert/strict";
import test from "node:test";

import {
  MessageRole,
  MemoryType,
  ObservationCategory,
  ResearchStatus,
  Prisma,
} from "@prisma/client";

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
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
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
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webSearchStatus: "FAILED",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);

  assert.equal(payload.searchStatus, "FAILED");
  assert.equal(payload.webResults.length, 0);
  assert.equal(result.references.length, 0);
});

test("preserves historical entity and web research provenance", () => {
  const sourceMessageId = "assistant-message-1";

  const webResult = {
    title: "Example CRM Pricing",
    url: "https://example.com/pricing",
    content: "Professional plan costs $50 per user per month.",
    score: 0.95,
    publishedDate: "2026-12-01",
  };

  const evidence = {
    understanding: {
      originalQuery: "What changed about the CRM pricing?",
      searchTerms: ["CRM", "pricing"],
      entities: ["CRM"],
      intent: "HISTORICAL_RECALL",
      temporalConstraint: null,
      requiredSources: {
        memories: true,
        conversations: true,
        web: true,
      },
    },
    memories: [],
    matchedMessages: [],
    conversationContext: [
      {
        id: sourceMessageId,
        role: MessageRole.ASSISTANT,
        content: "I recommended Example CRM at $40 per user per month.",
        createdAt: new Date("2026-11-28T08:00:00.000Z"),
        conversationId: "conversation-1",
      },
    ],
    historicalEntities: [
      {
        name: "Example CRM",
        sourceMessageId,
        sourceRole: MessageRole.ASSISTANT,
        sourceQuote: "I recommended Example CRM at $40 per user per month.",
        sourceCreatedAt: new Date("2026-11-28T08:00:00.000Z"),
        observations: [
          {
            type: "PRICE",
            value: "$40",
            sourceQuote: "I recommended Example CRM at $40 per user per month.",
            planName: null,
            currency: "USD",
            billingInterval: "monthly",
            seatCount: null,
          },
        ],
      },
    ],
    historicalResearch: [
      {
        entityName: "Example CRM",
        sourceMessageId,
        sourceRole: "ASSISTANT",
        sourceCreatedAt: new Date("2026-11-28T08:00:00.000Z"),
        queryType: "PRICING",
        query: "Example CRM current pricing official pricing page",
        results: [webResult],
        responseTime: 350,
        error: null,
      },
    ],
    historicalObservations: [],
    webResults: [webResult],
    webSearchStatus: "SUCCESS",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);

  assert.equal(payload.conversations[0].messageId, sourceMessageId);

  assert.equal(
    payload.historicalEntities[0].sourceCitationId,
    "C1"
  );

  assert.equal(
    payload.historicalEntities[0].sourceMessageId,
    sourceMessageId
  );

  assert.equal(
    payload.historicalResearch[0].sourceCitationId,
    "C1"
  );

  assert.equal(
    payload.historicalResearch[0].entityName,
    "Example CRM"
  );

  assert.equal(
    payload.historicalResearch[0].queryType,
    "PRICING"
  );

  assert.equal(
    payload.historicalResearch[0].results[0].citationId,
    "W1"
  );

  assert.equal(
    payload.historicalResearch[0].results[0].url,
    webResult.url
  );

  assert.deepEqual(
    result.references.map((reference) => reference.id),
    ["C1", "W1"]
  );
});


test("formats persisted historical observations with H citations and provenance", () => {
  const evidence = {
    understanding: {
      originalQuery: "Did Example CRM change its pricing?",
      searchTerms: ["Example CRM", "pricing"],
      entities: ["Example CRM"],
      intent: "HISTORICAL_RECALL",
      temporalConstraint: null,
      requiredSources: {
        memories: true,
        conversations: true,
        web: true,
      },
    },
    memories: [],
    matchedMessages: [],
    conversationContext: [],
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [
      {
        id: "research-run-1",
        query: "Example CRM pricing",
        status: ResearchStatus.COMPLETED,
        startedAt: new Date("2026-11-28T08:00:00.000Z"),
        completedAt: new Date("2026-11-28T08:00:05.000Z"),
        error: null,
        createdAt: new Date("2026-11-28T08:00:05.000Z"),
        message: {
          id: "message-1",
          role: MessageRole.USER,
          createdAt: new Date("2026-11-28T08:00:00.000Z"),
        },
        sources: [
          {
            id: "source-1",
            title: "Example CRM Pricing",
            url: "https://example.com/pricing",
            domain: "example.com",
            citationId: "W1",
            publishedAt: new Date("2026-11-27T00:00:00.000Z"),
            retrievedAt: new Date("2026-11-28T08:00:04.000Z"),
            observations: [
              {
                id: "observation-1",
                entity: "Example CRM",
                category: ObservationCategory.PRICE,
                attribute: "Professional plan price",
                value: "$40 per user per month",
                numericValue: new Prisma.Decimal("40"),
                currency: "USD",
                unit: "user/month",
                plan: "Professional",
                conditions: null,
                details: null,
                evidenceQuote: "Professional plan costs $40 per user per month.",
                observedAt: new Date("2026-11-28T08:00:04.000Z"),
                createdAt: new Date("2026-11-28T08:00:05.000Z"),
              },
            ],
          },
        ],
      },
    ],
    webResults: [],
    webSearchStatus: "NOT_REQUESTED",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);

  const historicalRun = payload.historicalObservations[0];
  const historicalSource = historicalRun.sources[0];
  const observation = historicalSource.observations[0];

  assert.equal(historicalRun.researchRunId, "research-run-1");
  assert.equal(historicalRun.query, "Example CRM pricing");
  assert.equal(historicalRun.status, ResearchStatus.COMPLETED);

  assert.equal(historicalRun.sourceMessage.id, "message-1");
  assert.equal(historicalRun.sourceMessage.role, MessageRole.USER);
  assert.equal(
    historicalRun.sourceMessage.createdAt,
    "2026-11-28T08:00:00.000Z"
  );

  assert.equal(historicalSource.citationId, "H1");
  assert.equal(historicalSource.originalCitationId, "W1");
  assert.equal(historicalSource.url, "https://example.com/pricing");
  assert.equal(
    historicalSource.retrievedAt,
    "2026-11-28T08:00:04.000Z"
  );

  assert.equal(observation.entity, "Example CRM");
  assert.equal(observation.category, ObservationCategory.PRICE);
  assert.equal(observation.value, "$40 per user per month");
  assert.equal(observation.numericValue, "40");
  assert.equal(observation.currency, "USD");
  assert.equal(observation.plan, "Professional");
  assert.equal(
    observation.evidenceQuote,
    "Professional plan costs $40 per user per month."
  );
  assert.equal(
    observation.observedAt,
    "2026-11-28T08:00:04.000Z"
  );

  const historicalReference = result.references.find(
    (reference) => reference.id === "H1"
  );

  assert.ok(historicalReference);
  assert.equal(historicalReference.url, "https://example.com/pricing");
  assert.equal(
    historicalReference.content,
    "Professional plan costs $40 per user per month."
  );
});


test("preserves original source role and message ID for memory references", () => {
  const evidence = {
    understanding: {
      originalQuery: "What did we decide?",
      searchTerms: ["decide"],
      entities: [],
      intent: "HISTORICAL_RECALL",
      temporalConstraint: null,
      requiredSources: {
        memories: true,
        conversations: true,
        web: false,
      },
    },
    memories: [
      {
        id: "memory-user",
        type: MemoryType.DECISION,
        content: "The user chose PostgreSQL.",
        sourceQuote: "I chose PostgreSQL.",
        temporalText: null,
        occurredAt: null,
        validFrom: null,
        validTo: null,
        confidence: 0.95,
        sourceMessageId: "user-message-1",
        sourceMessage: {
          id: "user-message-1",
          role: "USER",
          content: "I chose PostgreSQL.",
          createdAt: new Date("2026-11-28T08:00:00.000Z"),
        },
        createdAt: new Date("2026-11-28T08:00:00.000Z"),
        score: 1,
      },
      {
        id: "memory-assistant",
        type: MemoryType.PREFERENCE,
        content: "The assistant recommended PostgreSQL.",
        sourceQuote: "I recommend PostgreSQL.",
        temporalText: null,
        occurredAt: null,
        validFrom: null,
        validTo: null,
        confidence: 0.9,
        sourceMessageId: "assistant-message-1",
        sourceMessage: {
          id: "assistant-message-1",
          role: "ASSISTANT",
          content: "I recommend PostgreSQL.",
          createdAt: new Date("2026-11-28T09:00:00.000Z"),
        },
        createdAt: new Date("2026-11-28T09:00:00.000Z"),
        score: 0.9,
      },
    ],
    matchedMessages: [],
    conversationContext: [],
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webResults: [],
    webSearchStatus: "NOT_REQUESTED",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);

  assert.equal(result.references[0].sourceRole, "USER");
  assert.equal(result.references[0].sourceMessageId, "user-message-1");
  assert.equal(result.references[0].sourceQuote, "I chose PostgreSQL.");

  assert.equal(result.references[1].sourceRole, "ASSISTANT");
  assert.equal(
    result.references[1].sourceMessageId,
    "assistant-message-1"
  );
  assert.equal(
    result.references[1].sourceQuote,
    "I recommend PostgreSQL."
  );
});

test("preserves original role and message ID for conversation references", () => {
  const evidence = {
    understanding: {
      originalQuery: "What happened?",
      searchTerms: ["happened"],
      entities: [],
      intent: "HISTORICAL_RECALL",
      temporalConstraint: null,
      requiredSources: {
        memories: false,
        conversations: true,
        web: false,
      },
    },
    memories: [],
    matchedMessages: [],
    conversationContext: [
      {
        id: "user-message-1",
        role: MessageRole.USER,
        content: "I selected PostgreSQL.",
        createdAt: new Date("2026-11-28T08:00:00.000Z"),
        conversationId: "conversation-1",
      },
      {
        id: "assistant-message-1",
        role: MessageRole.ASSISTANT,
        content: "I recommended PostgreSQL.",
        createdAt: new Date("2026-11-28T08:01:00.000Z"),
        conversationId: "conversation-1",
      },
    ],
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webResults: [],
    webSearchStatus: "NOT_REQUESTED",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);

  assert.equal(result.references[0].sourceRole, MessageRole.USER);
  assert.equal(
    result.references[0].sourceMessageId,
    "user-message-1"
  );
  assert.equal(
    result.references[0].sourceQuote,
    "I selected PostgreSQL."
  );

  assert.equal(result.references[1].sourceRole, MessageRole.ASSISTANT);
  assert.equal(
    result.references[1].sourceMessageId,
    "assistant-message-1"
  );
  assert.equal(
    result.references[1].sourceQuote,
    "I recommended PostgreSQL."
  );
});

test("does not assign conversation provenance to web references", () => {
  const evidence = {
    understanding: {
      originalQuery: "What is PostgreSQL?",
      searchTerms: ["PostgreSQL"],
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
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webResults: [
      {
        title: "PostgreSQL Documentation",
        url: "https://www.postgresql.org/docs/",
        content: "PostgreSQL is an open-source relational database.",
        score: 0.95,
        publishedDate: null,
      },
    ],
    webSearchStatus: "SUCCESS",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const webReference = result.references[0];

  assert.equal(webReference.id, "W1");
  assert.equal(webReference.type, "web");
  assert.equal(webReference.url, "https://www.postgresql.org/docs/");
  assert.equal(webReference.sourceRole, undefined);
  assert.equal(webReference.sourceMessageId, undefined);
  assert.equal(webReference.sourceQuote, undefined);
});

test("preserves official ownership verification on web references", () => {
  const evidence = {
    understanding: {
      originalQuery: "HubSpot pricing",
      searchTerms: ["HubSpot", "pricing"],
      entities: ["HubSpot"],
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
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webResults: [
      {
        title: "HubSpot Pricing",
        url: "https://www.hubspot.com/pricing",
        content: "Starter pricing",
        score: 0.95,
        publishedDate: null,
        vendorName: "HubSpot",
        sourceKind: "LIKELY_VENDOR_OWNED" as const,
        officialOwnershipVerified: true,
      },
      {
        title: "HubSpot Comparison",
        url: "https://example.com/hubspot",
        content: "Third-party pricing comparison",
        score: 0.85,
        publishedDate: null,
        vendorName: "HubSpot",
        sourceKind: "UNVERIFIED" as const,
        officialOwnershipVerified: false,
      },
    ],
    webSearchStatus: "SUCCESS",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);

  assert.equal(
    result.references[0].officialOwnershipVerified,
    true
  );

  assert.equal(
    result.references[1].officialOwnershipVerified,
    false
  );
});


test("preserves research dimension in web evidence and references", () => {
  const evidence = {
    understanding: {
      originalQuery: "Compare CRM pricing",
      searchTerms: ["CRM", "pricing"],
      entities: ["CRM"],
      intent: "GENERAL_SEARCH",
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
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webResults: [
      {
        title: "Example CRM Pricing",
        url: "https://example.com/pricing",
        content: "Pricing information.",
        score: 0.95,
        publishedDate: null,
        researchDimension: "PRICING" as const,
      },
    ],
    webSearchStatus: "SUCCESS",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);
  const webReference = result.references.find(
    (reference) => reference.id === "W1"
  );

  assert.equal(payload.webResults[0].researchDimension, "PRICING");
  assert.deepEqual(
    payload.webResults[0].researchDimensions,
    ["PRICING"]
  );

  assert.ok(webReference);
  assert.equal(webReference.researchDimension, "PRICING");
  assert.deepEqual(webReference.researchDimensions, ["PRICING"]);
});

test("merges research dimensions for duplicate URLs without creating duplicate citations", () => {
  const evidence = {
    understanding: {
      originalQuery: "Compare CRM pricing and features",
      searchTerms: ["CRM", "pricing", "features"],
      entities: ["CRM"],
      intent: "GENERAL_SEARCH",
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
    historicalEntities: [],
    historicalResearch: [],
    historicalObservations: [],
    webResults: [
      {
        title: "Example CRM",
        url: "https://example.com",
        content: "CRM pricing and features.",
        score: 0.95,
        publishedDate: null,
        researchDimension: "PRICING" as const,
      },
      {
        title: "Example CRM",
        url: "https://example.com",
        content: "CRM pricing and features.",
        score: 0.90,
        publishedDate: null,
        researchDimension: "FEATURES" as const,
      },
    ],
    webSearchStatus: "SUCCESS",
  } satisfies RetrievedEvidence;

  const result = formatRetrievedEvidence(evidence);
  const payload = JSON.parse(result.content);
  const webReferences = result.references.filter(
    (reference) => reference.type === "web"
  );

  assert.equal(payload.webResults.length, 1);
  assert.equal(webReferences.length, 1);

  assert.equal(payload.webResults[0].id, "W1");
  assert.equal(payload.webResults[0].researchDimension, "PRICING");
  assert.deepEqual(
    payload.webResults[0].researchDimensions,
    ["PRICING", "FEATURES"]
  );

  assert.equal(webReferences[0].id, "W1");
  assert.equal(webReferences[0].researchDimension, "PRICING");
  assert.deepEqual(
    webReferences[0].researchDimensions,
    ["PRICING", "FEATURES"]
  );
});
