
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type {
  LLMProvider,
  ChatRequest,
  ChatResponse,
} from "@/lib/ai";
import type { RetrievedMessage } from "../types";
import { extractHistoricalEntities } from "./extractor";

class MockLLMProvider implements LLMProvider {
  constructor(private readonly output: string) {}

  async chat(_request: ChatRequest): Promise<ChatResponse> {
    return {
      content: this.output,
      model: "mock-model",
      done: true,
    };
  }
}

const userMessage: RetrievedMessage = {
  id: "message-1",
  role: "USER",
  content: "We shortlisted HubSpot and Salesforce for our sales team.",
  createdAt: new Date("2026-11-30T10:00:00.000Z"),
  conversationId: "conversation-1",
};

const assistantMessage: RetrievedMessage = {
  id: "message-2",
  role: "ASSISTANT",
  content: "You could also consider Pipedrive.",
  createdAt: new Date("2026-11-30T10:01:00.000Z"),
  conversationId: "conversation-1",
};

describe("extractHistoricalEntities", () => {
  it("extracts entities with valid source provenance", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "HubSpot",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot",
            observations: [],
          },
          {
            name: "Salesforce",
            sourceMessageId: "message-1",
            sourceQuote: "Salesforce for our sales team.",
            observations: [],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage],
      provider
    );

    assert.equal(result.entities.length, 2);
    assert.equal(result.entities[0].name, "HubSpot");
    assert.equal(result.entities[0].sourceRole, "USER");
    assert.equal(
      result.entities[0].sourceCreatedAt.toISOString(),
      userMessage.createdAt.toISOString()
    );
    assert.equal(result.rejectedCount, 0);
    assert.equal(result.rejectedObservationCount, 0);
    assert.equal(result.model, "mock-model");
  });

  it("rejects entities with unsupported source quotes", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "HubSpot",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot and Zoho.",
            observations: [],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage],
      provider
    );

    assert.equal(result.entities.length, 0);
    assert.equal(result.rejectedCount, 1);
  });

  it("rejects entities with unknown source message IDs", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "HubSpot",
            sourceMessageId: "unknown-message",
            sourceQuote: "We shortlisted HubSpot",
            observations: [],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage],
      provider
    );

    assert.equal(result.entities.length, 0);
    assert.equal(result.rejectedCount, 1);
  });

  it("rejects entities whose names are absent from their source quotes", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "Salesforce",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot",
            observations: [],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage],
      provider
    );

    assert.equal(result.entities.length, 0);
    assert.equal(result.rejectedCount, 1);
  });

  it("preserves assistant provenance without treating it as user confirmation", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "Pipedrive",
            sourceMessageId: "message-2",
            sourceQuote: "You could also consider Pipedrive.",
            observations: [],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage, assistantMessage],
      provider
    );

    assert.equal(result.entities.length, 1);
    assert.equal(result.entities[0].name, "Pipedrive");
    assert.equal(result.entities[0].sourceRole, "ASSISTANT");
  });

  it("rejects unsupported historical observations", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "HubSpot",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot",
            observations: [
              {
                type: "PRICE",
                value: "$99/month",
                sourceQuote: "HubSpot costs $99/month.",
                planName: null,
                currency: "USD",
                billingInterval: "monthly",
                seatCount: null,
              },
            ],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage],
      provider
    );

    assert.equal(result.entities.length, 1);
    assert.equal(result.entities[0].observations.length, 0);
    assert.equal(result.rejectedObservationCount, 1);
    assert.equal(result.rejectedCount, 0);
  });

  it("preserves valid historical price observations", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "HubSpot",
            sourceMessageId: "message-3",
            sourceQuote: "HubSpot costs $20 per user per month.",
            observations: [
              {
                type: "PRICE",
                value: "$20 per user per month",
                sourceQuote: "HubSpot costs $20 per user per month.",
                planName: null,
                currency: "USD",
                billingInterval: "monthly",
                seatCount: null,
              },
            ],
          },
        ],
      })
    );

    const pricingMessage: RetrievedMessage = {
      id: "message-3",
      role: "ASSISTANT",
      content: "HubSpot costs $20 per user per month.",
      createdAt: new Date("2026-11-30T10:00:00.000Z"),
      conversationId: "conversation-1",
    };

    const result = await extractHistoricalEntities(
      [pricingMessage],
      provider
    );

    assert.equal(result.entities.length, 1);
    assert.equal(result.entities[0].observations.length, 1);
    assert.equal(
      result.entities[0].observations[0].value,
      "$20 per user per month"
    );
    assert.equal(result.rejectedObservationCount, 0);
  });

  it("rejects malformed JSON", async () => {
    const provider = new MockLLMProvider("This is not JSON");

    await assert.rejects(
      () => extractHistoricalEntities([userMessage], provider),
      /invalid JSON/
    );
  });

  it("rejects an invalid extraction schema", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot",
            observations: [],
          },
        ],
      })
    );

    await assert.rejects(
      () => extractHistoricalEntities([userMessage], provider),
      /invalid schema/
    );
  });

  it("returns an empty result without calling the provider for empty messages", async () => {
    const provider = new MockLLMProvider("invalid JSON");

    const result = await extractHistoricalEntities([], provider);

    assert.equal(result.entities.length, 0);
    assert.equal(result.rejectedCount, 0);
    assert.equal(result.rejectedObservationCount, 0);
    assert.equal(result.model, "not_requested");
  });

  it("removes duplicate entities from the same source message", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        entities: [
          {
            name: "HubSpot",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot",
            observations: [],
          },
          {
            name: "hubspot",
            sourceMessageId: "message-1",
            sourceQuote: "We shortlisted HubSpot",
            observations: [],
          },
        ],
      })
    );

    const result = await extractHistoricalEntities(
      [userMessage],
      provider
    );

    assert.equal(result.entities.length, 1);
    assert.equal(result.rejectedCount, 1);
  });
});

it("rejects a price belonging to another product in the same message", async () => {
  const pricingMessage: RetrievedMessage = {
    id: "message-4",
    role: "ASSISTANT",
    content:
      "HubSpot costs $20 per user per month. Salesforce costs $50 per user per month.",
    createdAt: new Date("2026-11-30T10:00:00.000Z"),
    conversationId: "conversation-1",
  };

  const provider = new MockLLMProvider(
    JSON.stringify({
      entities: [
        {
          name: "HubSpot",
          sourceMessageId: "message-4",
          sourceQuote: "HubSpot costs $20 per user per month.",
          observations: [
            {
              type: "PRICE",
              value: "$50 per user per month",
              sourceQuote: "Salesforce costs $50 per user per month.",
              planName: null,
              currency: "USD",
              billingInterval: "monthly",
              seatCount: null,
            },
          ],
        },
      ],
    })
  );

  const result = await extractHistoricalEntities(
    [pricingMessage],
    provider
  );

  assert.equal(result.entities.length, 1);
  assert.equal(result.entities[0].observations.length, 0);
  assert.equal(result.rejectedObservationCount, 1);
});