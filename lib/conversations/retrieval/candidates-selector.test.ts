
import assert from "node:assert/strict";
import test from "node:test";

import type { LLMProvider } from "@/lib/ai";
import type { ChatRequest, ChatResponse } from "@/lib/ai";

import {
  selectRelevantHistoricalCandidates,
} from "./candidates-selector";

import type {
  HistoricalConversationCandidate,
} from "./candidates";

function createMockProvider(content: string): LLMProvider {
  return {
    async chat(_request: ChatRequest): Promise<ChatResponse> {
      return {
        content,
        model: "mock-model",
        done: true,
      };
    },
  };
}

function createCandidate(
  conversationId: string,
  content: string
): HistoricalConversationCandidate {
  return {
    conversationId,
    title: "Historical conversation",
    updatedAt: new Date("2026-11-28T10:00:00.000Z"),
    messages: [
      {
        id: `message-${conversationId}`,
        role: "ASSISTANT" as never,
        content,
        createdAt: new Date("2026-11-28T09:00:00.000Z"),
        conversationId,
      },
    ],
  };
}

test("returns only selected candidates", async () => {
  const candidates = [
    createCandidate("conversation-1", "I recommend HubSpot."),
    createCandidate("conversation-2", "We discussed PostgreSQL."),
  ];

  const provider = createMockProvider(
    JSON.stringify({
      conversationIds: ["conversation-1"],
    })
  );

  const result = await selectRelevantHistoricalCandidates(
    "Which products did you recommend?",
    candidates,
    provider
  );

  assert.deepEqual(
    result.candidates.map((candidate) => candidate.conversationId),
    ["conversation-1"]
  );

  assert.deepEqual(result.rejectedIds, []);
  assert.equal(result.model, "mock-model");
});

test("rejects IDs not present in the candidate set", async () => {
  const candidates = [
    createCandidate("conversation-1", "I recommend HubSpot."),
  ];

  const provider = createMockProvider(
    JSON.stringify({
      conversationIds: [
        "conversation-1",
        "fabricated-conversation",
      ],
    })
  );

  const result = await selectRelevantHistoricalCandidates(
    "Which products did you recommend?",
    candidates,
    provider
  );

  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.rejectedIds, [
    "fabricated-conversation",
  ]);
});

test("removes duplicate selected IDs", async () => {
  const candidates = [
    createCandidate("conversation-1", "I recommend HubSpot."),
  ];

  const provider = createMockProvider(
    JSON.stringify({
      conversationIds: [
        "conversation-1",
        "conversation-1",
      ],
    })
  );

  const result = await selectRelevantHistoricalCandidates(
    "Which products did you recommend?",
    candidates,
    provider
  );

  assert.equal(result.candidates.length, 1);
});

test("returns empty candidates without calling the provider", async () => {
  let called = false;

  const provider: LLMProvider = {
    async chat(): Promise<ChatResponse> {
      called = true;

      return {
        content: '{"conversationIds":[]}',
        model: "mock-model",
        done: true,
      };
    },
  };

  const result = await selectRelevantHistoricalCandidates(
    "Which products did you recommend?",
    [],
    provider
  );

  assert.deepEqual(result.candidates, []);
  assert.equal(result.model, "not_requested");
  assert.equal(called, false);
});

test("rejects invalid JSON", async () => {
  const provider = createMockProvider("not json");

  await assert.rejects(
    () =>
      selectRelevantHistoricalCandidates(
        "Which products did you recommend?",
        [
          createCandidate("conversation-1", "I recommend HubSpot."),
        ],
        provider
      ),
    /invalid JSON/
  );
});

test("rejects invalid response schema", async () => {
  const provider = createMockProvider(
    JSON.stringify({
      conversationIds: [123],
    })
  );

  await assert.rejects(
    () =>
      selectRelevantHistoricalCandidates(
        "Which products did you recommend?",
        [
          createCandidate("conversation-1", "I recommend HubSpot."),
        ],
        provider
      ),
    /invalid schema/
  );
});
