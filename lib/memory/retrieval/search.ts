import { prisma } from "@/lib/prisma";
import type {
  MemorySearchInput,
  MemorySearchResult,
  RetrievedMemory,
} from "./types";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const MAX_QUERY_LENGTH = 500;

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

  const memories = await prisma.$queryRaw<RetrievedMemory[]>`
    SELECT
      "id",
      "type",
      "content",
      "sourceQuote",
      "temporalText",
      "occurredAt",
      "validFrom",
      "validTo",
      "confidence",
      "sourceMessageId",
      "createdAt",
      ts_rank_cd(
        "searchVector",
        websearch_to_tsquery('english'::regconfig, ${query})
      ) AS "score"
    FROM "Memory"
    WHERE
      "userId" = ${input.userId}
      AND "status" = 'ACTIVE'::"MemoryStatus"
      AND "searchVector" @@
        websearch_to_tsquery('english'::regconfig, ${query})
    ORDER BY
      "score" DESC,
      "createdAt" DESC
    LIMIT ${limit}
  `;

  return {
    memories,
    query,
    total: memories.length,
  };
}