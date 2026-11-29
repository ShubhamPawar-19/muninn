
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
          role:
            index % 2 === 0
              ? MessageRole.USER
              : MessageRole.ASSISTANT,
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

    assert.deepEqual(result.matchedMessageIds, [
      context.messages[2].id,
    ]);

    assert.ok(
      result.messages.some(
        (message) => message.id === context.messages[2].id
      )
    );
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("preserves USER and ASSISTANT message roles", async () => {
  const context = await createTestContext();

  try {
    const result = await expandConversationContext({
      userId: context.user.id,
      messageIds: [context.messages[2].id],
      windowSize: 2,
    });

    assert.deepEqual(
      result.messages.map((message) => message.role),
      [
        MessageRole.USER,
        MessageRole.ASSISTANT,
        MessageRole.USER,
        MessageRole.ASSISTANT,
        MessageRole.USER,
      ]
    );
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("returns expanded messages in chronological order", async () => {
  const context = await createTestContext();

  try {
    const result = await expandConversationContext({
      userId: context.user.id,
      messageIds: [
        context.messages[3].id,
        context.messages[1].id,
      ],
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

    assert.ok(
      context.messages.every((message) =>
        messageIds.includes(message.id)
      )
    );
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("always includes the exact matched message when timestamps are identical", async () => {
  const context = await createTestContext();

  try {
    const sharedTimestamp = new Date("2026-11-24T11:00:00.000Z");

    const first = await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.USER,
        content: "First message with shared timestamp",
        createdAt: sharedTimestamp,
      },
    });

    const second = await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.ASSISTANT,
        content: "Second message with shared timestamp",
        createdAt: sharedTimestamp,
      },
    });

    for (const matchedId of [first.id, second.id]) {
      const result = await expandConversationContext({
        userId: context.user.id,
        messageIds: [matchedId],
        windowSize: 0,
      });

      assert.ok(
        result.messages.some((message) => message.id === matchedId),
        `Matched message ${matchedId} must always be included`
      );

      assert.ok(result.matchedMessageIds.includes(matchedId));
    }
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});
