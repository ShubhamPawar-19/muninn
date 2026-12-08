import {
  persistResearch,
  getOrCreateResearchRun,
  claimResearchSource,
  completeResearchSource,
  failResearchSource,
  finalizeResearchRun,
  failExhaustedResearchSources,
  findRecoverableResearchRuns,
  MAX_RESEARCH_EXTRACTION_ATTEMPTS,
} from "./persistence";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PersistResearchInput } from "./persistence";
import { prisma } from "@/lib/prisma";
import type { ResearchObservationCandidate } from "./schemas";
const sourceContent =
  "The Professional plan costs $49 per user per month and includes workflow automation.";

const validObservation: ResearchObservationCandidate = {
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

async function createTestContext() {
  const user = await prisma.user.create({
    data: {},
  });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Research persistence test",
    },
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: "USER",
      content: "Research CRM pricing.",
    },
  });

  return { user, conversation, message };
}

function createInput(
  context: Awaited<ReturnType<typeof createTestContext>>
): PersistResearchInput {
  return {
    userId: context.user.id,
    messageId: context.message.id,
    query: "Research CRM pricing",
    status: "COMPLETED",
    startedAt: new Date("2026-12-03T10:00:00.000Z"),
    completedAt: new Date("2026-12-03T10:00:05.000Z"),
    error: null,
    sources: [
      {
        citationId: "W1",
        title: "Example CRM Pricing",
        url: "https://example.com/pricing",
        content: sourceContent,
        publishedDate: null,
      },
    ],
    observations: [
      {
        sourceUrl: "https://example.com/pricing",
        observations: [validObservation],
      },
    ],
  };
}

describe("persistResearch", () => {
  it("stores a research run, source, and observation", async () => {
    const context = await createTestContext();

    try {
      const result = await persistResearch(createInput(context));

      assert.equal(result.researchRun.messageId, context.message.id);
      assert.equal(result.researchRun.status, "COMPLETED");
      assert.equal(result.sourceCount, 1);
      assert.equal(result.observationCount, 1);

      const storedSources = await prisma.source.findMany({
        where: {
          researchRunId: result.researchRun.id,
        },
        include: {
          observations: true,
        },
      });

      assert.equal(storedSources.length, 1);
      assert.equal(storedSources[0].citationId, "W1");
      assert.equal(storedSources[0].snippet, sourceContent);
      assert.equal(storedSources[0].observations.length, 1);
      assert.equal(
        storedSources[0].observations[0].evidenceQuote,
        validObservation.evidenceQuote
      );
      assert.equal(
        storedSources[0].observations[0].sourceId,
        storedSources[0].id
      );
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("returns the existing research run when the same message is processed twice", async () => {
    const context = await createTestContext();

    try {
      const input = createInput(context);

      const firstResult = await persistResearch(input);
      const secondResult = await persistResearch(input);

      // Both calls must return the same research run.
      assert.equal(
        secondResult.researchRun.id,
        firstResult.researchRun.id
      );

      assert.equal(secondResult.sourceCount, 1);
      assert.equal(secondResult.observationCount, 1);

      // Verify that only one research run exists.
      const runs = await prisma.researchRun.findMany({
        where: {
          messageId: context.message.id,
        },
      });

      assert.equal(runs.length, 1);

      // Verify that only one source exists.
      const sources = await prisma.source.findMany({
        where: {
          researchRunId: firstResult.researchRun.id,
        },
        select: {
          id: true,
        },
      });

      assert.equal(sources.length, 1);

      // Verify that only one observation exists.
      const observations = await prisma.researchObservation.findMany({
        where: {
          sourceId: {
            in: sources.map((source) => source.id),
          },
        },
      });

      assert.equal(observations.length, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("rejects a message belonging to another user", async () => {
    const context = await createTestContext();
    const anotherUser = await prisma.user.create({
      data: {},
    });

    try {
      await assert.rejects(
        () =>
          persistResearch({
            ...createInput(context),
            userId: anotherUser.id,
          }),
        /Source user message not found/
      );

      const runs = await prisma.researchRun.findMany({
        where: { messageId: context.message.id },
      });

      assert.equal(runs.length, 0);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
      await prisma.user.delete({
        where: { id: anotherUser.id },
      });
    }
  });

  it("rolls back the entire transaction when evidence is invalid", async () => {
    const context = await createTestContext();

    try {
      const input = createInput(context);

      input.observations[0].observations = [
        {
          ...validObservation,
          evidenceQuote: "This quote does not exist in the source.",
        },
      ];

      await assert.rejects(
        () => persistResearch(input),
        /Evidence quote does not exist/
      );

      const runs = await prisma.researchRun.findMany({
        where: { messageId: context.message.id },
      });

      assert.equal(runs.length, 0);

      const sources = await prisma.source.findMany();
      const observations = await prisma.researchObservation.findMany();

      assert.equal(
        sources.some(
          (item) => item.url === "https://example.com/pricing"
        ),
        false
      );

      assert.equal(
        observations.some(
          (item) =>
            item.evidenceQuote === validObservation.evidenceQuote
        ),
        false
      );
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("records a failed research attempt without sources", async () => {
    const context = await createTestContext();

    try {
      const input = createInput(context);

      input.status = "FAILED";
      input.error = "Web search provider unavailable.";
      input.sources = [];
      input.observations = [];

      const result = await persistResearch(input);

      assert.equal(result.researchRun.status, "FAILED");
      assert.equal(
        result.researchRun.error,
        "Web search provider unavailable."
      );
      assert.equal(result.sourceCount, 0);
      assert.equal(result.observationCount, 0);

      const storedSources = await prisma.source.findMany({
        where: {
          researchRunId: result.researchRun.id,
        },
      });

      assert.equal(storedSources.length, 0);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });
});


function createPrepareInput(
  context: Awaited<ReturnType<typeof createTestContext>>
) {
  return {
    userId: context.user.id,
    messageId: context.message.id,
    query: "Research CRM pricing",
    webStatus: "SUCCESS" as const,
    startedAt: new Date("2026-12-03T10:00:00.000Z"),
    sources: [
      {
        citationId: "W1",
        title: "Example CRM Pricing",
        url: "https://example.com/pricing",
        content: sourceContent,
        publishedDate: null,
      },
    ],
  };
}

describe("research recovery lifecycle", () => {
  it("creates a research run and deduplicates sources across retries", async () => {
    const context = await createTestContext();

    try {
      const input = createPrepareInput(context);

      // Duplicate URL should not create a duplicate source.
      input.sources.push({
        ...input.sources[0],
        citationId: "W2",
      });

      const first = await getOrCreateResearchRun(input);

      assert.equal(first.researchRun.messageId, context.message.id);
      assert.equal(first.researchRun.status, "RUNNING");
      assert.equal(first.sources.length, 1);
      assert.equal(first.sources[0].extractionStatus, "PENDING");
      assert.equal(first.sources[0]._count.observations, 0);

      const second = await getOrCreateResearchRun(input);

      assert.equal(
        second.researchRun.id,
        first.researchRun.id
      );
      assert.equal(second.sources.length, 1);
      assert.equal(second.sources[0].id, first.sources[0].id);

      const runs = await prisma.researchRun.findMany({
        where: { messageId: context.message.id },
      });

      const sources = await prisma.source.findMany({
        where: { researchRunId: first.researchRun.id },
      });

      assert.equal(runs.length, 1);
      assert.equal(sources.length, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("prevents duplicate claims and fences off stale workers", async () => {
    const context = await createTestContext();

    try {
      const prepared = await getOrCreateResearchRun(
        createPrepareInput(context)
      );

      const sourceId = prepared.sources[0].id;

      // First worker acquires the source.
      const firstClaim = await claimResearchSource(sourceId);

      assert.ok(firstClaim);
      assert.equal(
        firstClaim.source.extractionStatus,
        "RUNNING"
      );

      // A second worker cannot claim a fresh RUNNING source.
      const duplicateClaim = await claimResearchSource(sourceId);

      assert.equal(duplicateClaim, null);

      // First worker fails.
      const failure = await failResearchSource(
        sourceId,
        firstClaim.claimToken,
        new Error("Temporary extraction failure")
      );

      assert.equal(failure.count, 1);

      const failedSource = await prisma.source.findUniqueOrThrow({
        where: { id: sourceId },
      });

      assert.equal(failedSource.extractionStatus, "FAILED");
      assert.equal(
        failedSource.lastError,
        "Temporary extraction failure"
      );
      assert.equal(failedSource.attemptCount, 1);

      // Second worker retries the failed source.
      const secondClaim = await claimResearchSource(sourceId);

      assert.ok(secondClaim);

      // An old worker must not be able to mark the new claim FAILED.
      const staleFailure = await failResearchSource(
        sourceId,
        firstClaim.claimToken,
        new Error("Old worker failure")
      );

      assert.equal(staleFailure.count, 0);

      // Simulate the second worker becoming stale.
      await prisma.source.update({
        where: { id: sourceId },
        data: {
          updatedAt: new Date(Date.now() - 60_000),
        },
      });

      // A third worker reclaims the stale source.
      const thirdClaim = await claimResearchSource(
        sourceId,
        1_000
      );

      assert.ok(thirdClaim);

      assert.notEqual(
        thirdClaim.claimToken.getTime(),
        secondClaim.claimToken.getTime()
      );

      // The second worker can no longer complete its old claim.
      await assert.rejects(
        completeResearchSource(
          context.user.id,
          sourceId,
          secondClaim.claimToken,
          [validObservation]
        ),
        /claim was lost/
      );

      // The current worker can complete successfully.
      const completion = await completeResearchSource(
        context.user.id,
        sourceId,
        thirdClaim.claimToken,
        [validObservation]
      );

      assert.equal(completion.observationCount, 1);

      const finalSource = await prisma.source.findUniqueOrThrow({
        where: { id: sourceId },
        include: { observations: true },
      });

      assert.equal(finalSource.extractionStatus, "COMPLETED");
      assert.equal(finalSource.attemptCount, 3);
      assert.equal(finalSource.lastError, null);
      assert.equal(finalSource.observations.length, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("rejects invalid evidence without partially completing a source", async () => {
    const context = await createTestContext();

    try {
      const prepared = await getOrCreateResearchRun(
        createPrepareInput(context)
      );

      const sourceId = prepared.sources[0].id;
      const claim = await claimResearchSource(sourceId);

      assert.ok(claim);

      const invalidObservation = {
        ...validObservation,
        evidenceQuote: "This quote does not exist in the source.",
      };

      await assert.rejects(
        completeResearchSource(
          context.user.id,
          sourceId,
          claim.claimToken,
          [invalidObservation]
        ),
        /Evidence quote does not exist/
      );

      // The failed transaction must leave the claim RUNNING.
      const afterFailure = await prisma.source.findUniqueOrThrow({
        where: { id: sourceId },
        include: { observations: true },
      });

      assert.equal(afterFailure.extractionStatus, "RUNNING");
      assert.equal(afterFailure.observations.length, 0);

      // The same valid claim can still complete.
      const completion = await completeResearchSource(
        context.user.id,
        sourceId,
        claim.claimToken,
        [validObservation]
      );

      assert.equal(completion.observationCount, 1);

      const completedSource = await prisma.source.findUniqueOrThrow({
        where: { id: sourceId },
        include: { observations: true },
      });

      assert.equal(completedSource.extractionStatus, "COMPLETED");
      assert.equal(completedSource.observations.length, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("rejects completion when the source belongs to another user", async () => {
    const context = await createTestContext();
    const anotherUser = await prisma.user.create({
      data: {},
    });

    try {
      const prepared = await getOrCreateResearchRun(
        createPrepareInput(context)
      );

      const sourceId = prepared.sources[0].id;
      const claim = await claimResearchSource(sourceId);

      assert.ok(claim);

      await assert.rejects(
        completeResearchSource(
          anotherUser.id,
          sourceId,
          claim.claimToken,
          [validObservation]
        ),
        /claim was lost or source ownership is invalid/
      );

      const storedSource = await prisma.source.findUniqueOrThrow({
        where: { id: sourceId },
      });

      assert.equal(storedSource.extractionStatus, "RUNNING");
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });

      await prisma.user.delete({
        where: { id: anotherUser.id },
      });
    }
  });

  it("finalizes research runs according to source and web-search statuses", async () => {
    const context = await createTestContext();

    try {
      const input = createPrepareInput(context);

      input.sources.push({
        citationId: "W2",
        title: "Example CRM Features",
        url: "https://example.com/features",
        content: "Example CRM includes workflow automation.",
        publishedDate: null,
      });

      const prepared = await getOrCreateResearchRun(input);

      const [firstSource, secondSource] = prepared.sources;

      // Pending sources mean processing is still underway.
      let result = await finalizeResearchRun(
        prepared.researchRun.id,
        "SUCCESS"
      );

      assert.equal(result.status, "RUNNING");
      assert.equal(result.completedAt, null);

      // One completed and one failed source means PARTIAL.
      await prisma.source.update({
        where: { id: firstSource.id },
        data: {
          extractionStatus: "COMPLETED",
          completedAt: new Date(),
        },
      });

      await prisma.source.update({
        where: { id: secondSource.id },
        data: {
          extractionStatus: "FAILED",
          lastError: "Extraction failed",
        },
      });

      result = await finalizeResearchRun(
        prepared.researchRun.id,
        "SUCCESS"
      );

      assert.equal(result.status, "PARTIAL");
      assert.match(result.error ?? "", /Extraction failed/);
      assert.ok(result.completedAt);

      // All sources completed means COMPLETED.
      await prisma.source.update({
        where: { id: secondSource.id },
        data: {
          extractionStatus: "COMPLETED",
          lastError: null,
          completedAt: new Date(),
        },
      });

      result = await finalizeResearchRun(
        prepared.researchRun.id,
        "SUCCESS"
      );

      assert.equal(result.status, "COMPLETED");
      assert.equal(result.error, null);

      // A partial web-search result remains PARTIAL.
      result = await finalizeResearchRun(
        prepared.researchRun.id,
        "PARTIAL"
      );

      assert.equal(result.status, "PARTIAL");

      // A failed web search takes precedence.
      result = await finalizeResearchRun(
        prepared.researchRun.id,
        "FAILED"
      );

      assert.equal(result.status, "FAILED");
      assert.equal(result.error, "Web research failed.");
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("handles concurrent research finalization without losing the latest source state", async () => {
    const context = await createTestContext();

    try {
      const prepared = await getOrCreateResearchRun(
        createPrepareInput(context)
      );

      const sourceId = prepared.sources[0].id;

      const claim = await claimResearchSource(sourceId);
      assert.ok(claim);

      // Complete the source and finalize concurrently.
      const [completion] = await Promise.all([
        completeResearchSource(
          context.user.id,
          sourceId,
          claim.claimToken,
          [validObservation]
        ),
        finalizeResearchRun(
          prepared.researchRun.id,
          "SUCCESS"
        ),
      ]);

      assert.equal(completion.observationCount, 1);

      // Re-finalize using the actual persisted state.
      const finalResult = await finalizeResearchRun(
        prepared.researchRun.id,
        "SUCCESS"
      );

      const storedSource = await prisma.source.findUniqueOrThrow({
        where: { id: sourceId },
      });

      assert.equal(storedSource.extractionStatus, "COMPLETED");
      assert.equal(finalResult.status, "COMPLETED");
      assert.ok(finalResult.completedAt);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });
  it("marks exhausted sources as FAILED without touching active or retryable sources", async () => {
    const context = await createTestContext();

    try {
      const input = createPrepareInput(context);

      input.sources.push(
        {
          citationId: "W2",
          title: "Stale Running Source",
          url: "https://example.com/stale",
          content: sourceContent,
          publishedDate: null,
        },
        {
          citationId: "W3",
          title: "Fresh Running Source",
          url: "https://example.com/fresh",
          content: sourceContent,
          publishedDate: null,
        },
        {
          citationId: "W4",
          title: "Retryable Source",
          url: "https://example.com/retryable",
          content: sourceContent,
          publishedDate: null,
        }
      );

      const prepared = await getOrCreateResearchRun(input);

      const [pending, stale, fresh, retryable] = prepared.sources;

      const now = new Date();

      // Exhausted PENDING source.
      await prisma.source.update({
        where: { id: pending.id },
        data: {
          attemptCount: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
          extractionStatus: "PENDING",
        },
      });

      // Exhausted stale RUNNING source.
      await prisma.source.update({
        where: { id: stale.id },
        data: {
          attemptCount: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
          extractionStatus: "RUNNING",
          updatedAt: new Date(now.getTime() - 60_000),
        },
      });

      // Exhausted but still actively RUNNING source.
      await prisma.source.update({
        where: { id: fresh.id },
        data: {
          attemptCount: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
          extractionStatus: "RUNNING",
          updatedAt: now,
        },
      });

      // A source that still has attempts remaining.
      await prisma.source.update({
        where: { id: retryable.id },
        data: {
          attemptCount: MAX_RESEARCH_EXTRACTION_ATTEMPTS - 1,
          extractionStatus: "PENDING",
        },
      });

      const exhaustedRuns = await failExhaustedResearchSources(
        5_000
      );

      assert.equal(exhaustedRuns.length, 1);
      assert.equal(
        exhaustedRuns[0].researchRunId,
        prepared.researchRun.id
      );
      assert.equal(exhaustedRuns[0].webStatus, "SUCCESS");

      const storedSources = await prisma.source.findMany({
        where: {
          researchRunId: prepared.researchRun.id,
        },
      });

      const sourceById = new Map(
        storedSources.map((source) => [source.id, source])
      );

      assert.equal(
        sourceById.get(pending.id)?.extractionStatus,
        "FAILED"
      );

      assert.equal(
        sourceById.get(stale.id)?.extractionStatus,
        "FAILED"
      );

      assert.match(
        sourceById.get(pending.id)?.lastError ?? "",
        /Maximum research extraction attempts reached/
      );

      assert.equal(
        sourceById.get(fresh.id)?.extractionStatus,
        "RUNNING"
      );

      assert.equal(
        sourceById.get(retryable.id)?.extractionStatus,
        "PENDING"
      );
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("discovers recoverable runs, reconstructs their input, and prevents duplicate reservations", async () => {
    const context = await createTestContext();

    try {
      const prepared = await getOrCreateResearchRun(
        createPrepareInput(context)
      );

      const firstRecovery = await findRecoverableResearchRuns({
        cooldownMs: 60_000,
        staleAfterMs: 60_000,
      });

      const recovered = firstRecovery.find(
        (run) => run.researchRunId === prepared.researchRun.id
      );

      assert.ok(recovered);

      assert.equal(recovered.input.userId, context.user.id);
      assert.equal(
        recovered.input.messageId,
        context.message.id
      );
      assert.equal(
        recovered.input.query,
        "Research CRM pricing"
      );
      assert.equal(recovered.input.status, "SUCCESS");

      assert.equal(
        recovered.input.startedAt,
        new Date("2026-12-03T10:00:00.000Z").toISOString()
      );

      assert.equal(recovered.input.sources.length, 1);

      assert.deepEqual(recovered.input.sources[0], {
        citationId: "W1",
        title: "Example CRM Pricing",
        url: "https://example.com/pricing",
        content: sourceContent,
        publishedDate: null,
        vendorName: null,
        sourceKind: "UNVERIFIED",
      });

      assert.ok(
        !Number.isNaN(
          new Date(recovered.input.completedAt).getTime()
        )
      );

      // The first call reserved the run. A second call inside
      // the cooldown window must not dispatch it again.
      const secondRecovery = await findRecoverableResearchRuns({
        cooldownMs: 60_000,
        staleAfterMs: 60_000,
      });

      assert.equal(
        secondRecovery.some(
          (run) => run.researchRunId === prepared.researchRun.id
        ),
        false
      );

      const storedRun = await prisma.researchRun.findUniqueOrThrow({
        where: { id: prepared.researchRun.id },
      });

      assert.ok(storedRun.recoveryScheduledAt);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });
});

it("allows only one worker to claim a pending source concurrently", async () => {
  const context = await createTestContext();

  try {
    const prepared = await getOrCreateResearchRun(
      createPrepareInput(context)
    );

    const sourceId = prepared.sources[0].id;

    const claims = await Promise.all([
      claimResearchSource(sourceId),
      claimResearchSource(sourceId),
    ]);

    assert.equal(claims.filter(Boolean).length, 1);

    const storedSource = await prisma.source.findUniqueOrThrow({
      where: { id: sourceId },
    });

    assert.equal(storedSource.extractionStatus, "RUNNING");
    assert.equal(storedSource.attemptCount, 1);
  } finally {
    await prisma.user.delete({
      where: { id: context.user.id },
    });
  }
});