import { prisma } from "@/lib/prisma";

import type { RetrievedMessage } from "./types";

const DEFAULT_CONTEXT_WINDOW = 3;
const MAX_CONTEXT_WINDOW = 10;

export interface ExpandConversationContextInput {
  userId: string;
  messageIds: string[];
  windowSize?: number;
}

export interface ExpandedConversationContext {
  matchedMessageIds: string[];
  messages: RetrievedMessage[];
}

export async function expandConversationContext(
  input: ExpandConversationContextInput
): Promise<ExpandedConversationContext> {
  if (!input.userId.trim()) {
    throw new Error("A user ID is required for context expansion.");
  }

  const messageIds = [...new Set(input.messageIds)].filter(Boolean);

  if (messageIds.length === 0) {
    return {
      matchedMessageIds: [],
      messages: [],
    };
  }

  const windowSize = Math.min(
    Math.max(
      Math.floor(input.windowSize ?? DEFAULT_CONTEXT_WINDOW),
      0
    ),
    MAX_CONTEXT_WINDOW
  );

  // First verify that every matched message belongs to this user.
  const matchedMessages = await prisma.message.findMany({
    where: {
      id: { in: messageIds },
      conversation: {
        userId: input.userId,
      },
    },
    select: {
      id: true,
      role: true,
      content: true,
      conversationId: true,
      createdAt: true,
    },
  });

  if (matchedMessages.length === 0) {
    return {
      matchedMessageIds: [],
      messages: [],
    };
  }

  const contextGroups = await Promise.all(
    matchedMessages.map(async (matchedMessage) => {
      const [before, after] = await Promise.all([
        prisma.message.findMany({
          where: {
            conversationId: matchedMessage.conversationId,
            conversation: {
              userId: input.userId,
            },
            createdAt: { lt: matchedMessage.createdAt },
          },
          orderBy: { createdAt: "desc" },
          take: windowSize,
          select: {
            id: true,
            role: true,
            content: true,
            createdAt: true,
            conversationId: true,
          },
        }),

        prisma.message.findMany({
          where: {
            conversationId: matchedMessage.conversationId,
            conversation: {
              userId: input.userId,
            },
            createdAt: { gt: matchedMessage.createdAt },
          },
          orderBy: { createdAt: "asc" },
          take: windowSize,
          select: {
            id: true,
            role: true,
            content: true,
            createdAt: true,
            conversationId: true,
          },
        }),
      ]);

      return [
        ...before.reverse(),
        matchedMessage,
        ...after,
      ];
    })
  );

  const uniqueMessages = new Map<string, RetrievedMessage>();

  for (const group of contextGroups) {
    for (const message of group) {
      uniqueMessages.set(message.id, message);
    }
  }

  const messages = [...uniqueMessages.values()].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  );

  const verifiedMatchedIds = matchedMessages.map(
    (message) => message.id
  );

  return {
    matchedMessageIds: verifiedMatchedIds,
    messages,
  };
}