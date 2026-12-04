
import { prisma } from "@/lib/prisma";

export interface RetrieveHistoricalResearchInput {
  userId: string;
  messageIds: string[];
}

export async function retrieveHistoricalResearch(
  input: RetrieveHistoricalResearchInput
) {
  if (!input.userId.trim()) {
    throw new Error("A user ID is required for historical research retrieval.");
  }

  const messageIds = [
    ...new Set(input.messageIds.filter((id) => id.trim().length > 0)),
  ];

  if (messageIds.length === 0) {
    return [];
  }

  return prisma.researchRun.findMany({
    where: {
      messageId: {
        in: messageIds,
      },
      message: {
        conversation: {
          userId: input.userId,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      query: true,
      status: true,
      startedAt: true,
      completedAt: true,
      error: true,
      createdAt: true,
      message: {
        select: {
          id: true,
          role: true,
          createdAt: true,
        },
      },
      sources: {
        orderBy: {
          retrievedAt: "asc",
        },
        select: {
          id: true,
          title: true,
          url: true,
          domain: true,
          citationId: true,
          publishedAt: true,
          retrievedAt: true,
          observations: {
            orderBy: {
              observedAt: "asc",
            },
            select: {
              id: true,
              entity: true,
              category: true,
              attribute: true,
              value: true,
              numericValue: true,
              currency: true,
              unit: true,
              plan: true,
              conditions: true,
              details: true,
              evidenceQuote: true,
              observedAt: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });
}

export type RetrievedHistoricalResearch =
  Awaited<ReturnType<typeof retrieveHistoricalResearch>>[number];
