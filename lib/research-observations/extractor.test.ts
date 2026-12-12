
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type {
  LLMProvider,
  ChatRequest,
  ChatResponse,
} from "@/lib/ai";

import { extractResearchObservations } from "./extractor";

class MockLLMProvider implements LLMProvider {
  public calls = 0;

  constructor(private readonly output: string) { }

  async chat(_request: ChatRequest): Promise<ChatResponse> {
    this.calls++;

    return {
      content: this.output,
      model: "mock-model",
      done: true,
    };
  }
}

const source = {
  title: "Example CRM Pricing",
  url: "https://example.com/pricing",
  content:
    "The Professional plan costs $49 per user per month and includes workflow automation.",
};

const validObservation = {
  entity: "Example CRM",
  category: "PRICE",
  attribute: "Professional plan price",
  value: "$49 per user per month",
  numericValue: 49,
  currency: "USD",
  unit: "per user per month",
  plan: "Professional",
  conditions: null,
  details: null,
  evidenceQuote:
    "The Professional plan costs $49 per user per month",
};

describe("extractResearchObservations", () => {
    it("normalizes JSON-stringified observation objects", async () => {
    const stringifiedObservation = JSON.stringify(validObservation);

    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          validObservation,
          stringifiedObservation,
        ],
      })
    );

    const result = await extractResearchObservations(source, provider);

    assert.equal(result.observations.length, 2);
    assert.equal(result.observations[0].attribute, "Professional plan price");
    assert.equal(result.observations[1].attribute, "Professional plan price");
    assert.equal(result.rejectedCount, 0);
  });

  it("normalizes mixed object and stringified observation arrays", async () => {
    const secondObservation = {
      ...validObservation,
      category: "FEATURE",
      attribute: "Workflow automation",
      value: "Includes workflow automation",
      numericValue: null,
      currency: null,
      unit: null,
      plan: null,
      evidenceQuote: "includes workflow automation",
    };

    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          validObservation,
          JSON.stringify(secondObservation),
        ],
      })
    );

    const result = await extractResearchObservations(source, provider);

    assert.equal(result.observations.length, 2);
    assert.equal(result.observations[0].category, "PRICE");
    assert.equal(result.observations[1].category, "FEATURE");
    assert.equal(result.rejectedCount, 0);
  });

  it("rejects malformed JSON strings inside the observations array", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          validObservation,
          '{"entity":"Broken observation"',
        ],
      })
    );

    await assert.rejects(
      () => extractResearchObservations(source, provider),
      /invalid schema/
    );
  });

  it("rejects valid JSON strings that do not contain observation objects", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          validObservation,
          JSON.stringify("not an observation object"),
        ],
      })
    );

    await assert.rejects(
      () => extractResearchObservations(source, provider),
      /invalid schema/
    );
  });
  it("extracts observations with exact source quotes", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [validObservation],
      })
    );

    const result = await extractResearchObservations(
      source,
      provider
    );

    assert.equal(result.observations.length, 1);
    assert.equal(result.observations[0].category, "PRICE");
    assert.equal(result.observations[0].numericValue, 49);
    assert.equal(result.rejectedCount, 0);
    assert.equal(result.model, "mock-model");
    assert.equal(provider.calls, 1);
  });

  it("normalizes string details into a structured note object", async () => {
    const detailsText = "Up to 65% off for new customers";

    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          {
            ...validObservation,
            details: detailsText,
          },
        ],
      })
    );

    const result = await extractResearchObservations(source, provider);

    assert.equal(result.observations.length, 1);
    assert.deepEqual(result.observations[0].details, {
      note: detailsText,
    });
    assert.equal(result.rejectedCount, 0);
  });

  it("rejects observations with fabricated evidence quotes", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          {
            ...validObservation,
            evidenceQuote: "The Enterprise plan costs $99 per month",
          },
        ],
      })
    );

    const result = await extractResearchObservations(
      source,
      provider
    );

    assert.equal(result.observations.length, 0);
    assert.equal(result.rejectedCount, 1);
  });

  it("rejects malformed JSON", async () => {
    const provider = new MockLLMProvider("This is not JSON");

    await assert.rejects(
      () => extractResearchObservations(source, provider),
      /invalid JSON/
    );
  });

  it("rejects a bare JSON array instead of the required object", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify([validObservation])
    );

    await assert.rejects(
      () => extractResearchObservations(source, provider),
      /invalid schema/
    );
  });

  it("rejects invalid observation schemas", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({
        observations: [
          {
            ...validObservation,
            category: "UNKNOWN",
          },
        ],
      })
    );

    await assert.rejects(
      () => extractResearchObservations(source, provider),
      /invalid schema/
    );
  });

  it("returns an empty result without calling the LLM for empty content", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({ observations: [] })
    );

    const result = await extractResearchObservations(
      { ...source, content: "   " },
      provider
    );

    assert.equal(result.observations.length, 0);
    assert.equal(result.rejectedCount, 0);
    assert.equal(result.model, "not-run");
    assert.equal(provider.calls, 0);
  });

  it("accepts an empty observation array", async () => {
    const provider = new MockLLMProvider(
      JSON.stringify({ observations: [] })
    );

    const result = await extractResearchObservations(
      source,
      provider
    );

    assert.equal(result.observations.length, 0);
    assert.equal(result.rejectedCount, 0);
    assert.equal(result.model, "mock-model");
    assert.equal(provider.calls, 1);
  });
});
