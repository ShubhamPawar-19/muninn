
import assert from "node:assert/strict";
import test from "node:test";

import { rankWebResults } from "./ranking";
import type { WebSearchResult } from "./types";

const referenceDate = new Date("2026-11-28T00:00:00.000Z");

function createResult(
  overrides: Partial<WebSearchResult> = {}
): WebSearchResult {
  return {
    title: "Test result",
    url: "https://example.com/article",
    content: "Test content",
    score: 0.8,
    publishedDate: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

test("ranks a trusted official source above a comparable blog", () => {
  const results = [
    createResult({
      title: "Secondary blog",
      url: "https://example.com/postgres",
      score: 0.8,
      publishedDate: "2026-09-16",
    }),
    createResult({
      title: "Official PostgreSQL documentation",
      url: "https://www.postgresql.org/docs/",
      score: 0.7,
      publishedDate: "2025-09-25",
    }),
  ];

  const ranked = rankWebResults({
    results,
    referenceDate,
    trustedDomains: ["postgresql.org"],
  });

  assert.equal(
    ranked[0].title,
    "Official PostgreSQL documentation"
  );

  assert.equal(ranked[0].ranking.authorityScore, 1);
});

test("recognizes trusted subdomains but not lookalike domains", () => {
  const results = [
    createResult({
      title: "Lookalike",
      url: "https://postgresql.org.example.com/article",
    }),
    createResult({
      title: "Trusted subdomain",
      url: "https://docs.postgresql.org/article",
    }),
  ];

  const ranked = rankWebResults({
    results,
    referenceDate,
    trustedDomains: ["postgresql.org"],
  });

  assert.equal(
    ranked.find((item) => item.title === "Trusted subdomain")
      ?.ranking.authorityScore,
    1
  );

  assert.equal(
    ranked.find((item) => item.title === "Lookalike")
      ?.ranking.authorityScore,
    0.5
  );
});

test("calculates freshness using publication date", () => {
  const results = [
    createResult({
      publishedDate: "2025-11-28T00:00:00.000Z",
    }),
  ];

  const [ranked] = rankWebResults({
    results,
    referenceDate,
  });

  assert.equal(ranked.ranking.freshnessScore, 0.5);
});

test("does not penalize results with missing or invalid dates", () => {
  const results = [
    createResult({
      title: "Missing date",
      publishedDate: null,
    }),
    createResult({
      title: "Invalid date",
      publishedDate: "not-a-date",
    }),
  ];

  const ranked = rankWebResults({
    results,
    referenceDate,
  });

  for (const result of ranked) {
    assert.equal(result.ranking.freshnessScore, null);
    assert.ok(Number.isFinite(result.ranking.finalScore));
  }
});

test("preserves original order when final scores are equal", () => {
  const results = [
    createResult({ title: "First" }),
    createResult({ title: "Second" }),
  ];

  const ranked = rankWebResults({
    results,
    referenceDate,
  });

  assert.deepEqual(
    ranked.map((result) => result.title),
    ["First", "Second"]
  );
});
