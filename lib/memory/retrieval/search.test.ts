
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "@/lib/prisma";
import { searchMemories } from "./search";
import type { MemoryCandidate } from "../schemas";
import { persistMemories } from "../persistence";

const createTestContext = async () => {
  const user = await prisma.user.create({
    data: {},
  });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Memory retrieval test",
    },
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: "USER",
      content:
        "I decided to use PostgreSQL for the Muninn database.",
    },
  });

  const memory: MemoryCandidate = {
    type: "DECISION",
    content: "The user decided to use PostgreSQL for storage.",
    sourceQuote: "Muninn database",
    temporalText: null,
    occurredAt: null,
    validFrom: null,
    validTo: null,
    confidence: 0.95,
  };

  await persistMemories({
    userId: user.id,
    sourceMessageId: message.id,
    memories: [memory],
  });

  return { user, conversation, message };
};

describe("searchMemories", () => {
    it("returns the original source message provenance", async () => {
    const context = await createTestContext();

    try {
      const result = await searchMemories({
        userId: context.user.id,
        query: "PostgreSQL",
      });

      const memory = result.memories[0];

      assert.equal(memory.sourceMessageId, context.message.id);
      assert.equal(memory.sourceMessage.id, context.message.id);
      assert.equal(memory.sourceMessage.role, "USER");
      assert.equal(
        memory.sourceMessage.content,
        context.message.content
      );
      assert.equal(
        memory.sourceMessage.createdAt.getTime(),
        context.message.createdAt.getTime()
      );
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("finds memories matching their content", async () => {
    const context = await createTestContext();

    try {
      const result = await searchMemories({
        userId: context.user.id,
        query: "PostgreSQL",
      });

      assert.equal(result.total, 1);
      assert.match(result.memories[0].content, /PostgreSQL/);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("finds memories matching their source quote", async () => {
    const context = await createTestContext();

    try {
      const result = await searchMemories({
        userId: context.user.id,
        query: "Muninn database",
      });

      assert.equal(result.total, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("does not return another user's memories", async () => {
    const context = await createTestContext();

    try {
      const result = await searchMemories({
        userId: "different-user-id",
        query: "PostgreSQL",
      });

      assert.equal(result.total, 0);
      assert.deepEqual(result.memories, []);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("returns no results for an empty query", async () => {
    const result = await searchMemories({
      userId: "unused-user",
      query: "   ",
    });

    assert.equal(result.total, 0);
    assert.deepEqual(result.memories, []);
  });

  it("respects the requested result limit", async () => {
    const context = await createTestContext();

    try {
      await prisma.memory.create({
        data: {
          userId: context.user.id,
          sourceMessageId: context.message.id,
          type: "FACT",
          content: "PostgreSQL supports database indexing.",
          sourceQuote: "PostgreSQL",
          confidence: 0.9,
        },
      });

      const result = await searchMemories({
        userId: context.user.id,
        query: "PostgreSQL",
        limit: 1,
      });

      assert.equal(result.memories.length, 1);
      assert.equal(result.total, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });
});
