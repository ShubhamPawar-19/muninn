
import assert from "node:assert/strict";
import test from "node:test";

import { TavilySearchProvider } from "./tavily";

test("normalizes Tavily search results", async (t) => {
  process.env.TAVILY_API_KEY = "test-key";

  t.mock.method(globalThis, "fetch", async () => {
    return new Response(
      JSON.stringify({
        results: [
          {
            title: "PostgreSQL Documentation",
            url: "https://www.postgresql.org/docs/",
            content: "Official PostgreSQL documentation.",
            score: 0.95,
            published_date: "2026-11-27",
          },
        ],
        response_time: 0.42,
      }),
      { status: 200 }
    );
  });

  const provider = new TavilySearchProvider();
  const result = await provider.search({
    query: "PostgreSQL latest features",
  });

  assert.equal(result.query, "PostgreSQL latest features");
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].title, "PostgreSQL Documentation");
  assert.equal(result.results[0].score, 0.95);
  assert.equal(result.responseTime, 0.42);
});

test("passes include domains to Tavily", async (t) => {
  process.env.TAVILY_API_KEY = "test-key";

  let requestBody: Record<string, unknown> | undefined;

  t.mock.method(
  globalThis,
  "fetch",
  async (_url: string | URL | Request, init?: RequestInit) => {
    requestBody = JSON.parse(String(init?.body));

    return new Response(
      JSON.stringify({
        results: [],
        response_time: 0.2,
      }),
      { status: 200 }
    );
  }
);

  const provider = new TavilySearchProvider();

  await provider.search({
    query: "HubSpot CRM official pricing",
    maxResults: 3,
    includeDomains: ["hubspot.com"],
  });

  assert.deepEqual(requestBody?.include_domains, ["hubspot.com"]);
  assert.equal(requestBody?.max_results, 3);
});

test("normalizes and deduplicates include domains", async (t) => {
  process.env.TAVILY_API_KEY = "test-key";

  let requestBody: Record<string, unknown> | undefined;

  t.mock.method(
  globalThis,
  "fetch",
  async (_url: string | URL | Request, init?: RequestInit) => {
    requestBody = JSON.parse(String(init?.body));

    return new Response(
      JSON.stringify({ results: [] }),
      { status: 200 }
    );
  }
);

  const provider = new TavilySearchProvider();

  await provider.search({
    query: "HubSpot pricing",
    includeDomains: [
      " hubspot.com ",
      "HUBSPOT.COM",
    ],
  });

  assert.deepEqual(requestBody?.include_domains, ["hubspot.com"]);
});

test("rejects invalid include domains", async () => {
  process.env.TAVILY_API_KEY = "test-key";

  const provider = new TavilySearchProvider();

  await assert.rejects(
    provider.search({
      query: "HubSpot pricing",
      includeDomains: ["https://hubspot.com/pricing"],
    }),
    /Invalid Tavily include domain/
  );
});

test("discards malformed results and invalid URLs", async (t) => {
  process.env.TAVILY_API_KEY = "test-key";

  t.mock.method(globalThis, "fetch", async () => {
    return new Response(
      JSON.stringify({
        results: [
          {
            title: "Valid result",
            url: "https://example.com",
            content: "Valid content",
          },
          {
            title: "Invalid URL",
            url: "javascript:alert(1)",
            content: "Invalid content",
          },
          {
            title: "Missing URL",
            content: "Missing URL field",
          },
        ],
      }),
      { status: 200 }
    );
  });

  const provider = new TavilySearchProvider();
  const result = await provider.search({ query: "test query" });

  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].title, "Valid result");
});

test("throws when Tavily returns an API error", async (t) => {
  process.env.TAVILY_API_KEY = "test-key";

  t.mock.method(globalThis, "fetch", async () => {
    return new Response("Unauthorized", { status: 401 });
  });

  const provider = new TavilySearchProvider();

  await assert.rejects(
    provider.search({ query: "test query" }),
    /Tavily API error \(401\)/
  );
});
