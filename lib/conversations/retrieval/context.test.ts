import assert from "node:assert/strict";
import test from "node:test";

import { MessageRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { expandConversationContext } from "./context";

async function createTestContext() {
  const user = await prisma.user.create({
    data: {},
  });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Context expansion test",
    },
  });

  const timestamps = [
    "2026-11-24T10:00:00.000Z",
    "2026-11-24T10:01:00.000Z",
    "2026-11-24T10:02:00.000Z",
    "2026-11-24T10:03:00.000Z",
    "2026-11-24T10:04:00.000Z",
  ];

  const messages = await Promise.all(
    timestamps.map((createdAt, index) =>
      prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: index % 2 === 0 ? MessageRole.USER : MessageRole.ASSISTANT,
          content: `Test message ${index + 1}`,
          createdAt: new Date(createdAt),
        },
      })
    )
  );

  return { user, conversation, messages };
}

test("retrieves messages before and after the matched message", async () => {
  const context = await createTestContext();

  try {
    const result = await expandConversationContext({
      userId: context.user.id,
      messageIds: [context.messages[2].id],
      windowSize: 2,
    });

    assert.equal(result.messages.length, 5);
    assert.equal(result.messages[0].content, "Test message 1");
    assert.equal(result.messages[2].content, "Test message 3");
    assert.equal(result.messages[4].content, "Test message 5");
    assert.deepEqual(result.matchedMessageIds, [context.messages[2].id]);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("returns expanded messages in chronological order", async () => {
  const context = await createTestContext();

  try {
    const result = await expandConversationContext({
      userId: context.user.id,
      messageIds: [context.messages[3].id, context.messages[1].id],
      windowSize: 1,
    });

    const timestamps = result.messages.map(
      (message) => message.createdAt.getTime()
    );

    assert.deepEqual(
      timestamps,
      [...timestamps].sort((a, b) => a - b)
    );
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("does not expose another user's conversation", async () => {
  const context = await createTestContext();

  try {
    const result = await expandConversationContext({
      userId: "nonexistent-user",
      messageIds: [context.messages[2].id],
      windowSize: 2,
    });

    assert.deepEqual(result.matchedMessageIds, []);
    assert.deepEqual(result.messages, []);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("removes duplicate messages from overlapping context windows", async () => {
  const context = await createTestContext();

  try {
    const result = await expandConversationContext({
      userId: context.user.id,
      messageIds: [
        context.messages[1].id,
        context.messages[2].id,
      ],
      windowSize: 2,
    });

    const messageIds = result.messages.map((message) => message.id);

    assert.equal(messageIds.length, 5);
    assert.equal(new Set(messageIds).size, 5);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});