
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { prisma } from "@/lib/prisma";
import { persistResearch } from "./persistence";
import { retrieveHistoricalResearch } from "./retrieval";

async function createTestContext() {
  const user = await prisma.user.create({ data: {} });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Historical research retrieval test",
    },
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: "USER",
      content: "Research Example CRM pricing.",
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    },
  });

  return { user, conversation, message };
}

async function persistTestResearch(
  context: Awaited<ReturnType<typeof createTestContext>>
) {
  return persistResearch({
    userId: context.user.id,
    messageId: context.message.id,
    query: "Research Example CRM pricing",
    status: "COMPLETED",
    startedAt: new Date("2026-12-01T10:00:00.000Z"),
    completedAt: new Date("2026-12-01T10:00:05.000Z"),
    sources: [
      {
        citationId: "W1",
        title: "Example CRM Pricing",
        url: "https://example.com/pricing",
        content:
          "The Professional plan costs $49 per user per month.",
        publishedDate: "2026-11-30",
      },
    ],
    observations: [
      {
        sourceUrl: "https://example.com/pricing",
        observations: [
          {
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
          },
        ],
      },
    ],
  });
}

describe("retrieveHistoricalResearch", () => {
  it("retrieves the original run, source, and observation", async () => {
    const context = await createTestContext();

    try {
      await persistTestResearch(context);

      const results = await retrieveHistoricalResearch({
        userId: context.user.id,
        messageIds: [context.message.id],
      });

      assert.equal(results.length, 1);

      const run = results[0];

      assert.equal(run.query, "Research Example CRM pricing");
      assert.equal(run.status, "COMPLETED");
      assert.equal(run.message.id, context.message.id);
      assert.equal(run.message.role, "USER");
      assert.equal(
        run.message.createdAt.toISOString(),
        "2026-12-01T10:00:00.000Z"
      );

      assert.equal(run.sources.length, 1);

      const source = run.sources[0];

      assert.equal(source.citationId, "W1");
      assert.equal(source.url, "https://example.com/pricing");
      assert.equal(source.title, "Example CRM Pricing");
      assert.equal(source.observations.length, 1);

      const observation = source.observations[0];

      assert.equal(observation.entity, "Example CRM");
      assert.equal(observation.category, "PRICE");
      assert.equal(observation.value, "$49 per user per month");
      assert.equal(observation.numericValue?.toString(), "49");
      assert.equal(
        observation.evidenceQuote,
        "The Professional plan costs $49 per user per month"
      );
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("only retrieves research for the requested message IDs", async () => {
    const context = await createTestContext();

    try {
      await persistTestResearch(context);

      const results = await retrieveHistoricalResearch({
        userId: context.user.id,
        messageIds: ["unrelated-message-id"],
      });

      assert.equal(results.length, 0);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("does not retrieve another user's research", async () => {
    const context = await createTestContext();
    const anotherUser = await prisma.user.create({ data: {} });

    try {
      await persistTestResearch(context);

      const results = await retrieveHistoricalResearch({
        userId: anotherUser.id,
        messageIds: [context.message.id],
      });

      assert.equal(results.length, 0);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });

      await prisma.user.delete({
        where: { id: anotherUser.id },
      });
    }
  });

  it("returns an empty array when no message IDs are supplied", async () => {
    const results = await retrieveHistoricalResearch({
      userId: "test-user",
      messageIds: [],
    });

    assert.deepEqual(results, []);
  });

  it("rejects a blank user ID", async () => {
    await assert.rejects(
      () =>
        retrieveHistoricalResearch({
          userId: " ",
          messageIds: ["some-message"],
        }),
      /A user ID is required/
    );
  });
});
