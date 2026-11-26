
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "@/lib/prisma";
import { persistMemories } from "./persistence";
import type { MemoryCandidate } from "./schemas";

const validMemory: MemoryCandidate = {
  type: "FACT",
  content: "The user is building Muninn.",
  sourceQuote: "I'm building Muninn",
  temporalText: null,
  occurredAt: null,
  validFrom: null,
  validTo: null,
  confidence: 0.95,
};

async function createTestContext() {
  const user = await prisma.user.create({
    data: {},
  });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Memory persistence test",
    },
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: "USER",
      content: "I'm building Muninn.",
    },
  });

  return { user, conversation, message };
}

describe("persistMemories", () => {
  it("stores valid memories with their source message", async () => {
    const context = await createTestContext();

    try {
      const result = await persistMemories({
        userId: context.user.id,
        sourceMessageId: context.message.id,
        memories: [validMemory],
      });

      assert.equal(result.length, 1);
      assert.equal(result[0].userId, context.user.id);
      assert.equal(result[0].sourceMessageId, context.message.id);
      assert.equal(result[0].sourceQuote, validMemory.sourceQuote);

      const stored = await prisma.memory.findMany({
        where: { userId: context.user.id },
      });

      assert.equal(stored.length, 1);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("rejects a message belonging to another user", async () => {
    const context = await createTestContext();
    const anotherUser = await prisma.user.create({ data: {} });

    try {
      await assert.rejects(
        () =>
          persistMemories({
            userId: anotherUser.id,
            sourceMessageId: context.message.id,
            memories: [validMemory],
          }),
        /Source user message not found/
      );
    } finally {
      await prisma.user.delete({ where: { id: context.user.id } });
      await prisma.user.delete({ where: { id: anotherUser.id } });
    }
  });

  it("rejects assistant messages as memory sources", async () => {
    const context = await createTestContext();

    const assistantMessage = await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: "ASSISTANT",
        content: "I'm building Muninn.",
      },
    });

    try {
      await assert.rejects(
        () =>
          persistMemories({
            userId: context.user.id,
            sourceMessageId: assistantMessage.id,
            memories: [validMemory],
          }),
        /Source user message not found/
      );
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("rolls back the entire batch if evidence is invalid", async () => {
    const context = await createTestContext();

    const invalidMemory: MemoryCandidate = {
      ...validMemory,
      content: "Unsupported claim.",
      sourceQuote: "This text does not exist in the message.",
    };

    try {
      await assert.rejects(
        () =>
          persistMemories({
            userId: context.user.id,
            sourceMessageId: context.message.id,
            memories: [validMemory, invalidMemory],
          }),
        /Source quote does not exist/
      );

      const stored = await prisma.memory.findMany({
        where: { userId: context.user.id },
      });

      assert.equal(stored.length, 0);
    } finally {
      await prisma.user.delete({
        where: { id: context.user.id },
      });
    }
  });

  it("returns an empty array without writing to the database", async () => {
    const result = await persistMemories({
      userId: "unused-user",
      sourceMessageId: "unused-message",
      memories: [],
    });

    assert.deepEqual(result, []);
  });
});
