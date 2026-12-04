
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PersistResearchInput } from "./persistence";
import { prisma } from "@/lib/prisma";
import { persistResearch } from "./persistence";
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
