
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { WebSearchProvider } from "@/lib/search/types";
import { executeHistoricalResearch } from "./search";
import type { HistoricalResearchQuery } from "./query-planner";

const queries: HistoricalResearchQuery[] = [
  {
    entityName: "HubSpot",
    sourceMessageId: "message-1",
    sourceRole: "ASSISTANT",
    sourceCreatedAt: new Date("2026-11-30T10:00:00.000Z"),
    queryType: "PRICING",
    query: "HubSpot current pricing official pricing page",
  },
  {
    entityName: "Salesforce",
    sourceMessageId: "message-1",
    sourceRole: "ASSISTANT",
    sourceCreatedAt: new Date("2026-11-30T10:00:00.000Z"),
    queryType: "PRICING",
    query: "Salesforce current pricing official pricing page",
  },
  {
    entityName: "Pipedrive",
    sourceMessageId: "message-1",
    sourceRole: "ASSISTANT",
    sourceCreatedAt: new Date("2026-11-30T10:00:00.000Z"),
    queryType: "PRICING",
    query: "Pipedrive current pricing official pricing page",
  },
];

describe("executeHistoricalResearch", () => {
  it("executes all searches and preserves entity provenance", async () => {
    const provider: WebSearchProvider = {
      async search(input) {
        return {
          query: input.query,
          responseTime: 0.2,
          results: [
            {
              title: `${input.query} result`,
              url: `https://example.com/${encodeURIComponent(input.query)}`,
              content: "Pricing information.",
              score: 0.9,
              publishedDate: null,
            },
          ],
        };
      },
    };

    const result = await executeHistoricalResearch(
      queries,
      provider
    );

    assert.equal(result.results.length, 3);
    assert.equal(result.succeededCount, 3);
    assert.equal(result.failedCount, 0);
    assert.equal(result.results[0].entityName, "HubSpot");
    assert.equal(result.results[0].sourceRole, "ASSISTANT");
    assert.equal(result.results[0].results.length, 1);
  });

  it("does not exceed the configured concurrency", async () => {
    let activeSearches = 0;
    let maximumActiveSearches = 0;

    const provider: WebSearchProvider = {
      async search(input) {
        activeSearches++;
        maximumActiveSearches = Math.max(
          maximumActiveSearches,
          activeSearches
        );

        try {
          await new Promise((resolve) =>
            setTimeout(resolve, 20)
          );

          return {
            query: input.query,
            responseTime: 0.02,
            results: [],
          };
        } finally {
          activeSearches--;
        }
      },
    };

    await executeHistoricalResearch(
      queries,
      provider,
      2
    );

    assert.equal(maximumActiveSearches, 2);
  });

  it("preserves successful results when one search fails", async () => {
    const provider: WebSearchProvider = {
      async search(input) {
        if (input.query.includes("Salesforce")) {
          throw new Error("Search timed out");
        }

        return {
          query: input.query,
          responseTime: 0.2,
          results: [],
        };
      },
    };

    const result = await executeHistoricalResearch(
      queries,
      provider,
      2
    );

    assert.equal(result.results.length, 3);
    assert.equal(result.succeededCount, 2);
    assert.equal(result.failedCount, 1);

    const failed = result.results.find(
      (item) => item.entityName === "Salesforce"
    );

    assert.equal(failed?.error, "Search timed out");
    assert.equal(failed?.results.length, 0);
  });

  it("returns an empty result without calling the provider", async () => {
    let searchCalled = false;

    const provider: WebSearchProvider = {
      async search() {
        searchCalled = true;

        return {
          query: "",
          results: [],
          responseTime: null,
        };
      },
    };

    const result = await executeHistoricalResearch(
      [],
      provider
    );

    assert.equal(searchCalled, false);
    assert.equal(result.results.length, 0);
    assert.equal(result.succeededCount, 0);
    assert.equal(result.failedCount, 0);
  });

  it("rejects an invalid concurrency limit", async () => {
    const provider: WebSearchProvider = {
      async search() {
        return {
          query: "",
          results: [],
          responseTime: null,
        };
      },
    };

    await assert.rejects(
      () => executeHistoricalResearch(queries, provider, 0),
      /positive integer/
    );
  });
});
