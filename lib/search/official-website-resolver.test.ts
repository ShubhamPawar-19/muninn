
import test from "node:test";
import assert from "node:assert/strict";
import {
  discoverWebsiteCandidates,
  extractDomainCandidate,
} from "./official-website-resolver";
import type { WebSearchResult } from "./types";

function createResult(
  url: string,
  title = "Search result"
): WebSearchResult {
  return {
    title,
    url,
    content: "Search result content",
    score: 0.9,
    publishedDate: null,
  };
}

test("extracts registrable domains correctly", () => {
  assert.equal(
    extractDomainCandidate("https://www.pipedrive.com/pricing"),
    "pipedrive.com"
  );

  assert.equal(
    extractDomainCandidate("https://docs.example.co.uk/article"),
    "example.co.uk"
  );
});

test("rejects invalid and unsupported URLs", () => {
  assert.equal(
    extractDomainCandidate("javascript:alert(1)"),
    null
  );

  assert.equal(
    extractDomainCandidate("https://localhost:3000"),
    null
  );

  assert.equal(
    extractDomainCandidate("not-a-url"),
    null
  );
});

test("groups search results by registrable domain", () => {
  const results = [
    createResult("https://www.pipedrive.com/"),
    createResult("https://www.pipedrive.com/pricing"),
    createResult("https://support.pipedrive.com/article"),
    createResult("https://www.g2.com/products/pipedrive"),
  ];

  const candidates = discoverWebsiteCandidates(results);

  assert.equal(candidates.length, 2);

  assert.equal(candidates[0].domain, "pipedrive.com");
  assert.equal(candidates[0].mentions, 3);

  assert.equal(candidates[1].domain, "g2.com");
  assert.equal(candidates[1].mentions, 1);
});

test("preserves the original result URLs and unique titles", () => {
  const candidates = discoverWebsiteCandidates([
    createResult("https://www.pipedrive.com/", "Pipedrive"),
    createResult("https://www.pipedrive.com/pricing", "Pipedrive"),
  ]);

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].searchResultUrls.length, 2);
  assert.deepEqual(candidates[0].titles, ["Pipedrive"]);
});

test("does not treat subdomains as separate candidate domains", () => {
  const candidates = discoverWebsiteCandidates([
    createResult("https://www.example.com/"),
    createResult("https://docs.example.com/"),
    createResult("https://support.example.com/"),
  ]);

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].domain, "example.com");
});
