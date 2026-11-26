
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { LLMProvider, ChatRequest, ChatResponse } from "@/lib/ai";
import { extractMemories } from "./extractor";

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

describe("extractMemories", () => {
  it("extracts valid memories with exact source quotes", async () => {
    const originalMessage =
      "I'm building Muninn, an AI research assistant.";

    const provider = new MockLLMProvider(
      JSON.stringify({
        memories: [
          {
            type: "FACT",
            content: "The user is building Muninn.",
            sourceQuote: "I'm building Muninn",
            temporalText: null,
            occurredAt: null,
            validFrom: null,
            validTo: null,
            confidence: 0.95,
          },
        ],
      })
    );

    const result = await extractMemories(originalMessage, provider);

    assert.equal(result.memories.length, 1);
    assert.equal(result.memories[0].type, "FACT");
    assert.equal(result.rejectedCount, 0);
    assert.equal(result.model, "mock-model");
  });

  it("rejects memories with unsupported source quotes", async () => {
    const originalMessage = "I'm building Muninn.";

    const provider = new MockLLMProvider(
      JSON.stringify({
        memories: [
          {
            type: "FACT",
            content: "The user is building an AI company.",
            sourceQuote: "I'm building an AI company",
            temporalText: null,
            occurredAt: null,
            validFrom: null,
            validTo: null,
            confidence: 0.95,
          },
        ],
      })
    );

    const result = await extractMemories(originalMessage, provider);

    assert.equal(result.memories.length, 0);
    assert.equal(result.rejectedCount, 1);
  });

  it("rejects malformed JSON", async () => {
    const provider = new MockLLMProvider("This is not JSON");

    await assert.rejects(
      () => extractMemories("I'm building Muninn.", provider),
      /invalid JSON/
    );
  });

  it("rejects invalid memory schema", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        memories: [
          {
            type: "UNKNOWN",
            content: "Some memory",
            sourceQuote: "Some memory",
            temporalText: null,
            occurredAt: null,
            validFrom: null,
            validTo: null,
            confidence: 0.95,
          },
        ],
      })
    );

    await assert.rejects(
      () => extractMemories("Some memory", provider),
      /invalid schema/
    );
  });

  it("returns an empty result when no memories are extracted", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({ memories: [] })
    );

    const result = await extractMemories("Hello!", provider);

    assert.equal(result.memories.length, 0);
    assert.equal(result.rejectedCount, 0);
  });
});
