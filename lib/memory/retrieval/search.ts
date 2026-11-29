
import { prisma } from "@/lib/prisma";
import type {
  MemorySearchInput,
  MemorySearchResult,
  RetrievedMemory,
} from "./types";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const MAX_QUERY_LENGTH = 500;

type MemoryRow = Omit<RetrievedMemory, "sourceMessage"> & {
  sourceRole: "USER" | "ASSISTANT";
  sourceContent: string;
  sourceCreatedAt: Date;
};

export async function searchMemories(
  input: MemorySearchInput
): Promise<MemorySearchResult> {
  const query = input.query.trim();

  if (!input.userId.trim()) {
    throw new Error("A user ID is required for memory retrieval.");
  }

  if (!query) {
    return {
      memories: [],
      query,
      total: 0,
    };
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

  const rows = await prisma.$queryRaw<MemoryRow[]>`
    SELECT
      memory."id",
      memory."type",
      memory."content",
      memory."sourceQuote",
      memory."temporalText",
      memory."occurredAt",
      memory."validFrom",
      memory."validTo",
      memory."confidence",
      memory."sourceMessageId",
      memory."createdAt",
      source."role" AS "sourceRole",
      source."content" AS "sourceContent",
      source."createdAt" AS "sourceCreatedAt",
      ts_rank_cd(
        memory."searchVector",
        websearch_to_tsquery('english'::regconfig, ${query})
      ) AS "score"
    FROM "Memory" AS memory
    INNER JOIN "Message" AS source
      ON source."id" = memory."sourceMessageId"
    WHERE
      memory."userId" = ${input.userId}
      AND memory."status" = 'ACTIVE'::"MemoryStatus"
      AND memory."searchVector" @@
        websearch_to_tsquery('english'::regconfig, ${query})
    ORDER BY
      "score" DESC,
      memory."createdAt" DESC
    LIMIT ${limit}
  `;

  const memories: RetrievedMemory[] = rows.map(
    ({ sourceRole, sourceContent, sourceCreatedAt, ...memory }) => ({
      ...memory,
      sourceMessage: {
        id: memory.sourceMessageId,
        role: sourceRole,
        content: sourceContent,
        createdAt: sourceCreatedAt,
      },
    })
  );

  return {
    memories,
    query,
    total: memories.length,
  };
}
