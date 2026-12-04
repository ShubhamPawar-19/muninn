
import type { WebSearchProvider, WebSearchResult } from "@/lib/search/types";
import type { HistoricalResearchQuery } from "./query-planner";

const DEFAULT_CONCURRENCY = 3;

export interface HistoricalResearchResult {
  entityName: string;
  sourceMessageId: string;
  sourceRole: string;
  sourceCreatedAt: Date;
  queryType: HistoricalResearchQuery["queryType"];
  query: string;
  results: WebSearchResult[];
  responseTime: number | null;
  error: string | null;
}

export interface HistoricalResearchExecution {
  results: HistoricalResearchResult[];
  succeededCount: number;
  failedCount: number;
  responseTime: number;
}

export async function executeHistoricalResearch(
  queries: HistoricalResearchQuery[],
  provider: WebSearchProvider,
  concurrency = DEFAULT_CONCURRENCY
): Promise<HistoricalResearchExecution> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("Concurrency must be a positive integer.");
  }

  if (queries.length === 0) {
    return {
      results: [],
      succeededCount: 0,
      failedCount: 0,
      responseTime: 0,
    };
  }

  const startedAt = Date.now();
  const results: HistoricalResearchResult[] = new Array(
    queries.length
  );

  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex++;

      if (index >= queries.length) {
        return;
      }

      const item = queries[index];

      try {
        const response = await provider.search({
          query: item.query,
          maxResults: 5,
        });

        results[index] = {
          entityName: item.entityName,
          sourceMessageId: item.sourceMessageId,
          sourceRole: item.sourceRole,
          sourceCreatedAt: item.sourceCreatedAt,
          queryType: item.queryType,
          query: item.query,
          results: response.results,
          responseTime: response.responseTime,
          error: null,
        };
      } catch (error) {
        results[index] = {
          entityName: item.entityName,
          sourceMessageId: item.sourceMessageId,
          sourceRole: item.sourceRole,
          sourceCreatedAt: item.sourceCreatedAt,
          queryType: item.queryType,
          query: item.query,
          results: [],
          responseTime: null,
          error:
            error instanceof Error
              ? error.message
              : "Unknown web search error",
        };
      }
    }
  }

  const workerCount = Math.min(concurrency, queries.length);

  await Promise.all(
    Array.from({ length: workerCount }, () => worker())
  );

  const succeededCount = results.filter(
    (result) => result.error === null
  ).length;

  return {
    results,
    succeededCount,
    failedCount: results.length - succeededCount,
    responseTime: Date.now() - startedAt,
  };
}
