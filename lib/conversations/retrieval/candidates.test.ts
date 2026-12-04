
import assert from "node:assert/strict";
import test from "node:test";

import { MessageRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { getHistoricalConversationCandidates } from "./candidates";

test("retrieves bounded recent conversations and their messages", async () => {
  const user = await prisma.user.create({ data: {} });

  try {
    const conversation = await prisma.conversation.create({
      data: {
        userId: user.id,
        title: "CRM recommendations",
      },
    });

    for (let index = 0; index < 10; index++) {
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role:
            index % 2 === 0
              ? MessageRole.USER
              : MessageRole.ASSISTANT,
          content: `Historical message ${index + 1}`,
          createdAt: new Date(
            `2026-11-24T10:${String(index).padStart(2, "0")}:00.000Z`
          ),
        },
      });
    }

    const result = await getHistoricalConversationCandidates({
      userId: user.id,
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].conversationId, conversation.id);
    assert.equal(result[0].messages.length, 8);

    assert.equal(
      result[0].messages[0].content,
      "Historical message 3"
    );

    assert.equal(
      result[0].messages[7].content,
      "Historical message 10"
    );
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
});

test("does not retrieve another user's conversations", async () => {
  const user = await prisma.user.create({ data: {} });

  try {
    await prisma.conversation.create({
      data: {
        userId: user.id,
        title: "Private conversation",
      },
    });

    const result = await getHistoricalConversationCandidates({
      userId: "nonexistent-user",
    });

    assert.deepEqual(result, []);
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
});


test("excludes only the current message while preserving its conversation", async () => {
  const user = await prisma.user.create({ data: {} });

  try {
    const current = await prisma.conversation.create({
      data: {
        userId: user.id,
        title: "Current conversation",
      },
    });

    const previousMessage = await prisma.message.create({
      data: {
        conversationId: current.id,
        role: MessageRole.USER,
        content: "Which CRM tools did we discuss?",
      },
    });

    const currentMessage = await prisma.message.create({
      data: {
        conversationId: current.id,
        role: MessageRole.USER,
        content: "What were those CRM tools?",
      },
    });

    const result = await getHistoricalConversationCandidates({
      userId: user.id,
      excludeMessageId: currentMessage.id,
    });

    const candidate = result.find(
      (item) => item.conversationId === current.id
    );

    assert.ok(candidate);
    assert.ok(
      candidate.messages.some(
        (message) => message.id === previousMessage.id
      )
    );
    assert.ok(
      candidate.messages.every(
        (message) => message.id !== currentMessage.id
      )
    );
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
});


test("enforces maximum candidate and message limits", async () => {
  const user = await prisma.user.create({ data: {} });

  try {
    const result = await getHistoricalConversationCandidates({
      userId: user.id,
      conversationLimit: 100,
      messagesPerConversation: 100,
    });

    assert.ok(result.length <= 10);
    assert.ok(
      result.every((candidate) => candidate.messages.length <= 8)
    );
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
});
