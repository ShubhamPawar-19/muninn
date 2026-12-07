
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  processResearch,
  type ProcessResearchDependencies,
  type ProcessResearchInput,
} from "./processor";

import type { PrepareResearchInput } from "./persistence";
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
  vendorName: "Example CRM",
  sourceKind: "LIKELY_VENDOR_OWNED",
} as unknown as PrepareResearchInput["sources"][number];

const preparedSource = {
  id: "source-1",
  title: "Example CRM Pricing",
  url: "https://example.com/pricing",
  snippet:
    "The Professional plan costs $49 per user per month.",
  vendorName: "Example CRM",
  sourceKind: "LIKELY_VENDOR_OWNED" as const,
  extractionStatus: "PENDING" as const,
  _count: { observations: 0 },
};

const claim = {
  source: {
    id: "source-1",
    title: "Example CRM Pricing",
    url: "https://example.com/pricing",
    snippet:
      "The Professional plan costs $49 per user per month.",
    vendorName: "Example CRM",
    sourceKind: "LIKELY_VENDOR_OWNED" as const,
    extractionStatus: "RUNNING" as const,
  },
  claimToken: new Date("2026-12-03T10:00:01.000Z"),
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
    getOrCreateResearchRun: async () => ({
      researchRun: { id: "research-run-1" },
      sources: [preparedSource],
    }),

    claimResearchSource: async () => claim,

    extractResearchObservations: async () => ({
      observations: [],
      rejectedCount: 0,
      model: "test-model",
    }),

    completeResearchSource: async (_userId, sourceId, _token, observations) => ({
      sourceId,
      observationCount: observations.length,
    }),

    failResearchSource: async () => ({
      count: 1,
    }),

    finalizeResearchRun: async (_researchRunId, webStatus) => ({
      status:
        webStatus === "FAILED"
          ? "FAILED"
          : webStatus === "PARTIAL"
            ? "PARTIAL"
            : "COMPLETED",
    }),

    ...overrides,
  };
}

describe("processResearch", () => {
  it("skips processing when web research was not requested", async () => {
    let preparationCalled = false;
    let extractionCalled = false;
    let finalizationCalled = false;

    const dependencies = createDependencies({
      getOrCreateResearchRun: async () => {
        preparationCalled = true;
        return {
          researchRun: { id: "research-run-1" },
          sources: [],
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

      finalizeResearchRun: async () => {
        finalizationCalled = true;
        return { status: "COMPLETED" };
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

    assert.equal(preparationCalled, false);
    assert.equal(extractionCalled, false);
    assert.equal(finalizationCalled, false);
  });

  it("extracts and completes observations for a pending vendor-owned source", async () => {
    let extractedInput:
      | {
          title: string;
          url: string;
          content: string;
          vendorName: string | null;
          sourceKind: string;
        }
      | undefined;

    let completedInput:
      | {
          userId: string;
          sourceId: string;
          claimToken: Date;
          observations: ResearchObservationCandidate[];
        }
      | undefined;

    let finalizedRunId: string | undefined;

    const dependencies = createDependencies({
      extractResearchObservations: async (input) => {
        extractedInput = input;

        return {
          observations: [observation],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      completeResearchSource: async (
        userId,
        sourceId,
        claimToken,
        observations
      ) => {
        completedInput = {
          userId,
          sourceId,
          claimToken,
          observations,
        };

        return {
          sourceId,
          observationCount: observations.length,
        };
      },

      finalizeResearchRun: async (researchRunId, webStatus) => {
        finalizedRunId = researchRunId;
        assert.equal(webStatus, "SUCCESS");

        return { status: "COMPLETED" };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.deepEqual(extractedInput, {
      title: "Example CRM Pricing",
      url: "https://example.com/pricing",
      content:
        "The Professional plan costs $49 per user per month.",
      vendorName: "Example CRM",
      sourceKind: "LIKELY_VENDOR_OWNED",
    });

    assert.deepEqual(completedInput, {
      userId: "user-1",
      sourceId: "source-1",
      claimToken: claim.claimToken,
      observations: [observation],
    });

    assert.equal(finalizedRunId, "research-run-1");

    assert.deepEqual(result, {
      skipped: false,
      alreadyProcessed: false,
      researchRunId: "research-run-1",
      status: "COMPLETED",
      sourceCount: 1,
      observationCount: 1,
      skippedSources: [],
    });
  });

  it("does not extract observations from discovery sources", async () => {
    let extractionCalled = false;
    let completedObservations:
      | ResearchObservationCandidate[]
      | undefined;

    const discoveryPreparedSource = {
      ...preparedSource,
      vendorName: null,
      sourceKind: "DISCOVERY" as const,
    };

    const discoveryClaim = {
      ...claim,
      source: {
        ...claim.source,
        vendorName: null,
        sourceKind: "DISCOVERY" as const,
      },
    };

    const dependencies = createDependencies({
      getOrCreateResearchRun: async () => ({
        researchRun: { id: "discovery-run" },
        sources: [discoveryPreparedSource],
      }),

      claimResearchSource: async () => discoveryClaim,

      extractResearchObservations: async () => {
        extractionCalled = true;
        return {
          observations: [observation],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      completeResearchSource: async (_userId, sourceId, _token, observations) => {
        completedObservations = observations;
        return {
          sourceId,
          observationCount: observations.length,
        };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.equal(extractionCalled, false);
    assert.deepEqual(completedObservations, []);
    assert.deepEqual(result.skippedSources, [
      "https://example.com/pricing",
    ]);
    assert.equal(result.observationCount, 0);
  });

  it("does not re-extract a source already marked COMPLETED", async () => {
    let claimCalled = false;
    let extractionCalled = false;

    const dependencies = createDependencies({
      getOrCreateResearchRun: async () => ({
        researchRun: { id: "existing-run" },
        sources: [
          {
            ...preparedSource,
            extractionStatus: "COMPLETED",
            _count: { observations: 2 },
          },
        ],
      }),

      claimResearchSource: async () => {
        claimCalled = true;
        return claim;
      },

      extractResearchObservations: async () => {
        extractionCalled = true;
        return {
          observations: [],
          rejectedCount: 0,
          model: "test-model",
        };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.equal(claimCalled, false);
    assert.equal(extractionCalled, false);

    assert.deepEqual(result, {
      skipped: false,
      alreadyProcessed: false,
      researchRunId: "existing-run",
      status: "COMPLETED",
      sourceCount: 1,
      observationCount: 2,
      skippedSources: ["https://example.com/pricing"],
    });
  });

  it("marks an extraction failure and throws so the job can retry", async () => {
    let failedSourceId: string | undefined;
    let finalized = false;

    const dependencies = createDependencies({
      extractResearchObservations: async () => {
        throw new Error("Test extraction failure");
      },

      failResearchSource: async (sourceId, claimToken, error) => {
        failedSourceId = sourceId;

        assert.equal(sourceId, "source-1");
        assert.equal(claimToken, claim.claimToken);
        assert.match(String(error), /Test extraction failure/);

        return { count: 1 };
      },

      finalizeResearchRun: async (_runId, webStatus) => {
        finalized = true;
        assert.equal(webStatus, "SUCCESS");

        return { status: "FAILED" };
      },
    });

    await assert.rejects(
      processResearch(createInput(), dependencies),
      /Research extraction failed for 1 source/
    );

    assert.equal(failedSourceId, "source-1");
    assert.equal(finalized, true);
  });

  it("retries only the failed source while preserving completed sources", async () => {
    type SourceState = {
      id: string;
      url: string;
      status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
      observationCount: number;
    };

    const states: SourceState[] = [
      {
        id: "source-1",
        url: "https://example.com/first",
        status: "PENDING",
        observationCount: 0,
      },
      {
        id: "source-2",
        url: "https://example.com/second",
        status: "PENDING",
        observationCount: 0,
      },
    ];

    const extractionCalls: string[] = [];

    const dependencies = createDependencies({
      getOrCreateResearchRun: async () => ({
        researchRun: { id: "retry-run" },
        sources: states.map((state) => ({
          id: state.id,
          title: state.id,
          url: state.url,
          snippet:
            "The Professional plan costs $49 per user per month.",
          vendorName: "Example CRM",
          sourceKind: "LIKELY_VENDOR_OWNED" as const,
          extractionStatus: state.status,
          _count: { observations: state.observationCount },
        })),
      }),

      claimResearchSource: async (sourceId) => {
        const state = states.find((item) => item.id === sourceId);

        if (!state) return null;

        if (
          state.status !== "PENDING" &&
          state.status !== "FAILED"
        ) {
          return null;
        }

        state.status = "RUNNING";

        return {
          source: {
            id: state.id,
            title: state.id,
            url: state.url,
            snippet:
              "The Professional plan costs $49 per user per month.",
            vendorName: "Example CRM",
            sourceKind: "LIKELY_VENDOR_OWNED" as const,
            extractionStatus: "RUNNING" as const,
          },
          claimToken: new Date(
            state.id === "source-1"
              ? "2026-12-03T10:00:01.000Z"
              : "2026-12-03T10:00:02.000Z"
          ),
        };
      },

      extractResearchObservations: async ({ url }) => {
        extractionCalls.push(url);

        if (
          url.endsWith("/second") &&
          extractionCalls.filter(
            (item) => item.endsWith("/second")
          ).length === 1
        ) {
          throw new Error("Temporary extraction failure");
        }

        return {
          observations: [observation],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      completeResearchSource: async (
        _userId,
        sourceId,
        _token,
        observations
      ) => {
        const state = states.find((item) => item.id === sourceId)!;

        state.status = "COMPLETED";
        state.observationCount = observations.length;

        return {
          sourceId,
          observationCount: observations.length,
        };
      },

      failResearchSource: async (sourceId) => {
        const state = states.find((item) => item.id === sourceId)!;
        state.status = "FAILED";

        return { count: 1 };
      },

      finalizeResearchRun: async () => ({
        status: states.every((state) => state.status === "COMPLETED")
          ? "COMPLETED"
          : "PARTIAL",
      }),
    });

    // First invocation: source 1 succeeds; source 2 fails.
    await assert.rejects(
      processResearch(
        createInput({
          sources: [source, source],
        }),
        dependencies
      ),
      /Research extraction failed for 1 source/
    );

    assert.equal(states[0].status, "COMPLETED");
    assert.equal(states[0].observationCount, 1);
    assert.equal(states[1].status, "FAILED");

    // Second invocation: only source 2 should be extracted again.
    const result = await processResearch(
      createInput({
        sources: [source, source],
      }),
      dependencies
    );

    assert.deepEqual(extractionCalls, [
      "https://example.com/first",
      "https://example.com/second",
      "https://example.com/second",
    ]);

    assert.equal(states[0].status, "COMPLETED");
    assert.equal(states[1].status, "COMPLETED");

    assert.equal(result.observationCount, 2);
    assert.equal(result.status, "COMPLETED");
  });

  it("does not fail when another worker already owns the source claim", async () => {
    let extractionCalled = false;

    const dependencies = createDependencies({
      claimResearchSource: async () => null,

      extractResearchObservations: async () => {
        extractionCalled = true;
        return {
          observations: [],
          rejectedCount: 0,
          model: "test-model",
        };
      },

      finalizeResearchRun: async () => ({
        status: "RUNNING",
      }),
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.equal(extractionCalled, false);

    assert.deepEqual(result, {
      skipped: false,
      alreadyProcessed: false,
      researchRunId: "research-run-1",
      status: "RUNNING",
      sourceCount: 1,
      observationCount: 0,
      skippedSources: ["https://example.com/pricing"],
    });
  });

  it("treats zero extracted observations as a successful extraction", async () => {
    let completionCalled = false;

    const dependencies = createDependencies({
      extractResearchObservations: async () => ({
        observations: [],
        rejectedCount: 0,
        model: "test-model",
      }),

      completeResearchSource: async (_userId, sourceId) => {
        completionCalled = true;

        return {
          sourceId,
          observationCount: 0,
        };
      },
    });

    const result = await processResearch(
      createInput(),
      dependencies
    );

    assert.equal(completionCalled, true);
    assert.equal(result.observationCount, 0);
    assert.equal(result.status, "COMPLETED");
  });

  it("passes PARTIAL and FAILED web statuses to finalization", async () => {
    const receivedStatuses: string[] = [];

    const dependencies = createDependencies({
      getOrCreateResearchRun: async () => ({
        researchRun: { id: "empty-run" },
        sources: [],
      }),

      finalizeResearchRun: async (_runId, webStatus) => {
        receivedStatuses.push(webStatus);

        return {
          status:
            webStatus === "FAILED" ? "FAILED" : "PARTIAL",
        };
      },
    });

    const partialResult = await processResearch(
      createInput({
        status: "PARTIAL",
        sources: [],
      }),
      dependencies
    );

    const failedResult = await processResearch(
      createInput({
        status: "FAILED",
        sources: [],
      }),
      dependencies
    );

    assert.deepEqual(receivedStatuses, ["PARTIAL", "FAILED"]);
    assert.equal(partialResult.status, "PARTIAL");
    assert.equal(failedResult.status, "FAILED");
  });
});
