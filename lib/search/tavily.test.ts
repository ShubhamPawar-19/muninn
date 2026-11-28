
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
