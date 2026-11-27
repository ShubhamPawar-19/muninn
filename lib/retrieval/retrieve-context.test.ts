
import assert from "node:assert/strict";
import test from "node:test";

import { MessageRole, MemoryType } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { persistMemories } from "@/lib/memory/persistence";
import { retrieveContext } from "./retrieve-context";

async function createTestContext() {
  const user = await prisma.user.create({
    data: {},
  });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Retrieval orchestration test",
    },
  });

  // Insert messages sequentially to avoid exhausting the small DB pool.
  const messages = [];

  messages.push(
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: "I decided to use PostgreSQL for database hosting.",
        createdAt: new Date("2026-11-24T10:00:00.000Z"),
      },
    })
  );

  messages.push(
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: MessageRole.ASSISTANT,
        content: "PostgreSQL is a reliable database option.",
        createdAt: new Date("2026-11-24T10:01:00.000Z"),
      },
    })
  );

  messages.push(
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: "I am comparing Neon hosting prices.",
        createdAt: new Date("2026-11-24T10:02:00.000Z"),
      },
    })
  );

  await persistMemories({
    userId: user.id,
    sourceMessageId: messages[0].id,
    memories: [
      {
        type: MemoryType.DECISION,
        content: "The user decided to use PostgreSQL for database hosting.",
        sourceQuote: "I decided to use PostgreSQL for database hosting.",
        temporalText: "last Tuesday",
        occurredAt: new Date("2026-11-24T10:00:00.000Z").toISOString(),
        validFrom: null,
        validTo: null,
        confidence: 0.95,
      },
    ],
  });

  return { user, conversation, messages };
}

test("retrieves memories and conversation evidence for historical questions", async () => {
  const context = await createTestContext();

  try {
    const result = await retrieveContext({
      userId: context.user.id,
      query: "What did I ask about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    });

    assert.equal(result.evidence.understanding.intent, "HISTORICAL_RECALL");
    assert.ok(result.evidence.memories.length > 0);
    assert.ok(result.evidence.matchedMessages.length > 0);
    assert.ok(result.evidence.conversationContext.length > 0);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("restricts conversation results to the requested date", async () => {
  const context = await createTestContext();

  try {
    await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.USER,
        content: "I am comparing PostgreSQL hosting plans.",
        createdAt: new Date("2026-11-25T10:00:00.000Z"),
      },
    });

    const result = await retrieveContext({
      userId: context.user.id,
      query: "What did I ask about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    });

    assert.ok(
      result.evidence.matchedMessages.every(
        (message) =>
          message.createdAt >= new Date("2026-11-24T00:00:00.000Z") &&
          message.createdAt < new Date("2026-11-25T00:00:00.000Z")
      )
    );
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("does not retrieve another user's evidence", async () => {
  const context = await createTestContext();

  try {
    const result = await retrieveContext({
      userId: "nonexistent-user",
      query: "What did I ask about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    });

    assert.equal(result.evidence.memories.length, 0);
    assert.equal(result.evidence.matchedMessages.length, 0);
    assert.equal(result.evidence.conversationContext.length, 0);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("does not search memory or conversations for general questions", async () => {
  const result = await retrieveContext({
    userId: "nonexistent-user",
    query: "Explain something interesting.",
    referenceDate: new Date("2026-11-27T10:00:00.000Z"),
    timeZone: "Asia/Kolkata",
  });

  assert.equal(result.evidence.memories.length, 0);
  assert.equal(result.evidence.matchedMessages.length, 0);
  assert.equal(result.evidence.conversationContext.length, 0);
  assert.equal(result.metadata.memoryCount, 0);
  assert.equal(result.metadata.matchedMessageCount, 0);
});
