
import assert from "node:assert/strict";
import test from "node:test";

import { discoverPostgresRelease } from "./release-discovery";
import type { WebSearchResult } from "./types";

function createResult(
  overrides: Partial<WebSearchResult> = {}
): WebSearchResult {
  return {
    title: "PostgreSQL: PostgreSQL 19 Released!",
    url: "https://www.postgresql.org/about/news/postgresql-19-released-3449",
    content:
      "The PostgreSQL Global Development Group announced PostgreSQL 19 Released on November 19, 2026.",
    score: 0.9,
    publishedDate: "2026-11-19",
    ...overrides,
  };
}

test("discovers a final PostgreSQL release from an official announcement", () => {
  const result = discoverPostgresRelease([createResult()]);

  assert.ok(result);
  assert.equal(result.subject, "PostgreSQL");
  assert.equal(result.version, "19");
  assert.equal(
    result.source.url,
    "https://www.postgresql.org/about/news/postgresql-19-released-3449"
  );
});

test("ignores PostgreSQL release candidate announcements", () => {
  const result = discoverPostgresRelease([
    createResult({
      title: "PostgreSQL 19 RC 2 Released!",
      url: "https://www.postgresql.org/about/news/postgresql-19-rc2-released",
      content: "PostgreSQL 19 RC 2 is now available.",
    }),
  ]);

  assert.equal(result, null);
});

test("ignores third-party release announcements", () => {
  const result = discoverPostgresRelease([
    createResult({
      url: "https://example.com/postgresql-19-released",
    }),
  ]);

  assert.equal(result, null);
});

test("returns null when no final release announcement is found", () => {
  const result = discoverPostgresRelease([
    createResult({
      title: "PostgreSQL latest versions",
      url: "https://www.postgresql.org/docs/current/",
      content: "Documentation for PostgreSQL.",
    }),
  ]);

  assert.equal(result, null);
});
