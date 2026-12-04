
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  processResearch,
  type ProcessResearchDependencies,
  type ProcessResearchInput,
} from "./processor";

import type { PersistResearchInput } from "./persistence";
import type { ResearchObservationCandidate } from "./schemas";

const observation: ResearchObservationCandidate = {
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

const source = {
  citationId: "W1",
  title: "Example CRM Pricing",
  url: "https://example.com/pricing",
  content:
    "The Professional plan costs $49 per user per month.",
  publishedDate: null,
};

function createInput(
  overrides: Partial<ProcessResearchInput> = {}
): ProcessResearchInput {
  return {
    userId: "user-1",
    messageId: "message-1",
    query: "Research CRM pricing",
    status: "SUCCESS",
    startedAt: "2026-12-03T10:00:00.000Z",
    completedAt: "2026-12-03T10:00:05.000Z",
    sources: [source],
    ...overrides,
  };
}

function createDependencies(
  overrides: Partial<ProcessResearchDependencies> = {}
): ProcessResearchDependencies {
  return {
    findExistingResearchResult: async () => null,

    extractResearchObservations: async () => ({
      observations: [],
      rejectedCount: 0,
      model: "test-model",
    }),

    persistResearch: async () => ({
      researchRun: { id: "research-run-1" },
      sourceCount: 1,
      observationCount: 0,
    }),

    ...overrides,
  };
}

describe("processResearch", () => {
  it("skips processing when web research was not requested", async () => {
    let lookupCalled = false;
    let extractionCalled = false;
    let persistenceCalled = false;

    const dependencies = createDependencies({
      findExistingResearchResult: async () => {
        lookupCalled = true;
        return null;
      },

      extractResearchObservations: async () => {
        extractionCalled = true;
        return {
          observations: [],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      persistResearch: async () => {
        persistenceCalled = true;
        return {
          researchRun: { id: "research-run-1" },
          sourceCount: 0,
          observationCount: 0,
        };
      },
    });

    const result = await processResearch(
      createInput({ status: "NOT_REQUESTED" }),
      dependencies
    );

    assert.deepEqual(result, {
      skipped: true,
      reason: "Web research was not requested.",
    });

    assert.equal(lookupCalled, false);
    assert.equal(extractionCalled, false);
    assert.equal(persistenceCalled, false);
  });

  it("returns an existing research run without repeating extraction", async () => {
    let extractionCalled = false;
    let persistenceCalled = false;

    const dependencies = createDependencies({
      findExistingResearchResult: async (userId, messageId) => {
        assert.equal(userId, "user-1");
        assert.equal(messageId, "message-1");

        return {
          researchRun: { id: "existing-run" },
          sourceCount: 2,
          observationCount: 3,
        };
      },

      extractResearchObservations: async () => {
        extractionCalled = true;
        return {
          observations: [],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      persistResearch: async () => {
        persistenceCalled = true;
        return {
          researchRun: { id: "new-run" },
          sourceCount: 0,
          observationCount: 0,
        };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.deepEqual(result, {
      skipped: false,
      alreadyProcessed: true,
      researchRunId: "existing-run",
      sourceCount: 2,
      observationCount: 3,
    });

    assert.equal(extractionCalled, false);
    assert.equal(persistenceCalled, false);
  });

  it("extracts observations and persists a successful research run", async () => {
    const extractedSources: string[] = [];
    const persistedInputs: PersistResearchInput[] = [];

    const dependencies = createDependencies({
      extractResearchObservations: async (sourceInput) => {
        extractedSources.push(sourceInput.url);

        return {
          observations: [observation],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      persistResearch: async (input) => {
        persistedInputs.push(input);

        return {
          researchRun: { id: "research-run-1" },
          sourceCount: input.sources.length,
          observationCount: 1,
        };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.deepEqual(extractedSources, [
      "https://example.com/pricing",
    ]);

    assert.equal(persistedInputs.length, 1);

    const persisted = persistedInputs[0];

    assert.equal(persisted.status, "COMPLETED");
    assert.equal(persisted.userId, "user-1");
    assert.equal(persisted.messageId, "message-1");
    assert.equal(persisted.query, "Research CRM pricing");
    assert.equal(persisted.error, null);
    assert.equal(persisted.sources.length, 1);

    assert.deepEqual(persisted.observations, [
      {
        sourceUrl: "https://example.com/pricing",
        observations: [observation],
      },
    ]);

    assert.equal(
      persisted.startedAt.toISOString(),
      "2026-12-03T10:00:00.000Z"
    );

    assert.equal(
      persisted.completedAt.toISOString(),
      "2026-12-03T10:00:05.000Z"
    );

    assert.deepEqual(result, {
      skipped: false,
      alreadyProcessed: false,
      researchRunId: "research-run-1",
      sourceCount: 1,
      observationCount: 1,
    });
  });

  it("preserves sources when observation extraction fails", async () => {
    const persistedInputs: PersistResearchInput[] = [];

    const dependencies = createDependencies({
      extractResearchObservations: async () => {
        throw new Error("Test extraction failure");
      },

      persistResearch: async (input) => {
        persistedInputs.push(input);

        return {
          researchRun: { id: "research-run-2" },
          sourceCount: input.sources.length,
          observationCount: 0,
        };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.equal(persistedInputs.length, 1);
    assert.equal(persistedInputs[0].sources.length, 1);
    assert.deepEqual(persistedInputs[0].observations, []);

    assert.equal(result.researchRunId, "research-run-2");
    assert.equal(result.sourceCount, 1);
    assert.equal(result.observationCount, 0);
  });

  it("maps PARTIAL and FAILED statuses correctly", async () => {
    const persistedInputs: PersistResearchInput[] = [];

    const dependencies = createDependencies({
      persistResearch: async (input) => {
        persistedInputs.push(input);

        return {
          researchRun: {
            id: `run-${persistedInputs.length}`,
          },
          sourceCount: 0,
          observationCount: 0,
        };
      },
    });

    await processResearch(
      createInput({
        status: "PARTIAL",
        sources: [],
      }),
      dependencies
    );

    await processResearch(
      createInput({
        status: "FAILED",
        sources: [],
      }),
      dependencies
    );

    assert.equal(persistedInputs.length, 2);

    assert.equal(persistedInputs[0].status, "PARTIAL");
    assert.equal(persistedInputs[0].error, null);

    assert.equal(persistedInputs[1].status, "FAILED");
    assert.equal(
      persistedInputs[1].error,
      "Web research failed."
    );
  });
});
