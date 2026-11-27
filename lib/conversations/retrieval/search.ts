import { MessageRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import type {
  ConversationSearchInput,
  ConversationSearchResult,
  RetrievedMessage,
} from "./types";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_QUERY_LENGTH = 500;

export async function searchConversations(
  input: ConversationSearchInput
): Promise<ConversationSearchResult> {
  const query = input.query.trim();

  if (!input.userId.trim()) {
    throw new Error("A user ID is required for conversation retrieval.");
  }

  if (!query) {
    return { messages: [], query, total: 0 };
  }

  if (query.length > MAX_QUERY_LENGTH) {
    throw new Error(
      `Search query cannot exceed ${MAX_QUERY_LENGTH} characters.`
    );
  }

  const limit = Math.min(
    Math.max(Math.floor(input.limit ?? DEFAULT_LIMIT), 1),
    MAX_LIMIT
  );

  const messages = await prisma.message.findMany({
    where: {
      conversation: {
        userId: input.userId,
      },
      role: {
        in: [MessageRole.USER, MessageRole.ASSISTANT],
      },
      content: {
        contains: query,
        mode: "insensitive",
      },
      ...(input.startDate || input.endDate
        ? {
            createdAt: {
              ...(input.startDate ? { gte: input.startDate } : {}),
              ...(input.endDate ? { lt: input.endDate } : {}),
            },
          }
        : {}),
    },
    select: {
      id: true,
      role: true,
      content: true,
      createdAt: true,
      conversationId: true,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: limit,
  });

  const results: RetrievedMessage[] = messages.map((message) => ({
    ...message,
    role: message.role,
  }));

  return {
    messages: results,
    query,
    total: results.length,
  };
}