
import { MessageRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import type { RetrievedMessage } from "./types";

const DEFAULT_CONVERSATION_LIMIT = 10;
const MAX_CONVERSATION_LIMIT = 10;

const DEFAULT_MESSAGES_PER_CONVERSATION = 8;
const MAX_MESSAGES_PER_CONVERSATION = 8;

export interface HistoricalConversationCandidate {
  conversationId: string;
  title: string;
  updatedAt: Date;
  messages: RetrievedMessage[];
}

export interface GetHistoricalCandidatesInput {
  userId: string;
  excludeMessageId?: string;
  conversationLimit?: number;
  messagesPerConversation?: number;
}

export async function getHistoricalConversationCandidates(
  input: GetHistoricalCandidatesInput
): Promise<HistoricalConversationCandidate[]> {
  if (!input.userId.trim()) {
    throw new Error("A user ID is required for historical retrieval.");
  }

  const conversationLimit = Math.min(
    Math.max(
      Math.floor(
        input.conversationLimit ?? DEFAULT_CONVERSATION_LIMIT
      ),
      1
    ),
    MAX_CONVERSATION_LIMIT
  );

  const messagesPerConversation = Math.min(
    Math.max(
      Math.floor(
        input.messagesPerConversation ??
          DEFAULT_MESSAGES_PER_CONVERSATION
      ),
      1
    ),
    MAX_MESSAGES_PER_CONVERSATION
  );

  const conversations = await prisma.conversation.findMany({
    where: {
      userId: input.userId,
    },
    orderBy: {
      updatedAt: "desc",
    },
    take: conversationLimit,
    select: {
      id: true,
      title: true,
      updatedAt: true,
      messages: {
        where: {
          role: {
            in: [MessageRole.USER, MessageRole.ASSISTANT],
          },
          ...(input.excludeMessageId
            ? { id: { not: input.excludeMessageId } }
            : {}),
        },
        orderBy: {
          createdAt: "desc",
        },
        take: messagesPerConversation,
        select: {
          id: true,
          role: true,
          content: true,
          createdAt: true,
          conversationId: true,
        },
      },
    },
  });

  return conversations.map((conversation) => ({
    conversationId: conversation.id,
    title: conversation.title,
    updatedAt: conversation.updatedAt,
    messages: conversation.messages
      .reverse()
      .map((message) => ({
        ...message,
        role: message.role,
      })),
  }));
}
