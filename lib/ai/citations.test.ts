
import assert from "node:assert/strict";
import test from "node:test";

import {
  validateCitations,
  associateClaimsWithCitations,
  resolveClaimEvidence,
} from "./citations";

import type { EvidenceReference } from "./evidence";

const references: EvidenceReference[] = [
  {
    id: "M1",
    type: "memory",
    title: "FACT",
    content: "User prefers PostgreSQL.",
  },
  {
    id: "C1",
    type: "conversation",
    title: "user message",
    content: "Asked about hosting.",
  },
  {
    id: "W1",
    type: "web",
    title: "Official documentation",
    url: "https://example.com",
    content: "PostgreSQL 19 release announcement.",
  },
  {
    id: "H1",
    type: "web",
    title: "Historical pricing observation",
    url: "https://example.com/old-pricing",
    content: "Professional plan cost $40 per user per month.",
  },
];

test("accepts citations that exist in retrieved evidence", () => {
  const result = validateCitations(
    "PostgreSQL was discussed previously [C1]. Current details are here [W1].",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.deepEqual(result.citedReferenceIds, ["C1", "W1"]);
  assert.deepEqual(result.invalidReferenceIds, []);
});

test("rejects citations that do not exist", () => {
  const result = validateCitations(
    "The pricing changed [W5].",
    references
  );

  assert.equal(result.referencesValid, false);
  assert.deepEqual(result.invalidReferenceIds, ["W5"]);
});

test("supports multiple citation types", () => {
  const result = validateCitations(
    "You previously decided this [M1], discussed it [C1], current evidence is available [W1], and historical research is available [H1].",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.equal(result.citedReferenceIds.length, 4);
});

test("does not count duplicate citations more than once", () => {
  const result = validateCitations(
    "See [W1]. The same source confirms this [W1].",
    references
  );

  assert.deepEqual(result.citedReferenceIds, ["W1"]);
});

test("returns valid when the answer has no citations", () => {
  const result = validateCitations(
    "I couldn't find enough evidence to answer confidently.",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.deepEqual(result.citedReferenceIds, []);
});

test("does not recognize malformed citation IDs", () => {
  const result = validateCitations(
    "These references are malformed [X1] [W-1] [M] [H].",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.deepEqual(result.citedReferenceIds, []);
});

test("accepts historical H citations", () => {
  const result = validateCitations(
    "The historical price was $40 per user per month [H1].",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.deepEqual(result.citedReferenceIds, ["H1"]);
  assert.deepEqual(result.invalidReferenceIds, []);
});

test("associates citations with individual claims", () => {
  const result = associateClaimsWithCitations(
    "PostgreSQL 19 was released [W1]. You researched hosting [C1]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "PostgreSQL 19 was released",
      citationIds: ["W1"],
    },
    {
      claim: "You researched hosting",
      citationIds: ["C1"],
    },
  ]);

  assert.deepEqual(result.uncitedClaims, []);
});

test("identifies claims without citations", () => {
  const result = associateClaimsWithCitations(
    "Pricing changed [W1]. The new price is lower."
  );

  assert.equal(result.claims.length, 1);

  assert.deepEqual(result.uncitedClaims, [
    "The new price is lower",
  ]);
});

test("removes duplicate citations from a claim", () => {
  const result = associateClaimsWithCitations(
    "PostgreSQL released a new version [W1] [W1]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "PostgreSQL released a new version",
      citationIds: ["W1"],
    },
  ]);
});

test("does not split decimal prices into separate claims", () => {
  const result = associateClaimsWithCitations(
    "The plan costs $19.99 per month [W1]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "The plan costs $19.99 per month",
      citationIds: ["W1"],
    },
  ]);
});

test("handles abbreviations in claims", () => {
  const result = associateClaimsWithCitations(
    "The U.S. pricing page lists the plan at $20 [W1]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "The U.S. pricing page lists the plan at $20",
      citationIds: ["W1"],
    },
  ]);
});

test("associates multiple citations with the same sentence", () => {
  const result = associateClaimsWithCitations(
    "The pricing changed [W1] [W2]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "The pricing changed",
      citationIds: ["W1", "W2"],
    },
  ]);
});

test("handles e.g. and i.e. abbreviations", () => {
  const result = associateClaimsWithCitations(
    "For example, e.g. annual billing is cheaper [W1]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "For example, e.g. annual billing is cheaper",
      citationIds: ["W1"],
    },
  ]);
});

test("associates historical citations with claims", () => {
  const result = associateClaimsWithCitations(
    "The historical price was $40 per user per month [H1]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "The historical price was $40 per user per month",
      citationIds: ["H1"],
    },
  ]);

  assert.deepEqual(result.uncitedClaims, []);
});

test("resolves a claim to its supporting reference", () => {
  const associations = associateClaimsWithCitations(
    "PostgreSQL 19 was released [W1]."
  );

  const result = resolveClaimEvidence(associations, references);

  assert.equal(result.claims.length, 1);
  assert.equal(result.claims[0].claim, "PostgreSQL 19 was released");

  assert.deepEqual(
    result.claims[0].references.map((reference) => reference.id),
    ["W1"]
  );

  assert.equal(
    result.claims[0].references[0].content,
    "PostgreSQL 19 release announcement."
  );
});

test("resolves historical citations to their evidence", () => {
  const associations = associateClaimsWithCitations(
    "The historical price was $40 per user per month [H1]."
  );

  const result = resolveClaimEvidence(associations, references);

  assert.equal(result.claims.length, 1);
  assert.equal(result.claims[0].references[0].id, "H1");
  assert.equal(
    result.claims[0].references[0].url,
    "https://example.com/old-pricing"
  );
  assert.equal(
    result.claims[0].references[0].content,
    "Professional plan cost $40 per user per month."
  );
});

test("resolves multiple references for one claim", () => {
  const associations = associateClaimsWithCitations(
    "Pricing changed [W1] [W2]."
  );

  const result = resolveClaimEvidence(associations, [
    ...references,
    {
      id: "W2",
      type: "web",
      title: "Pricing page",
      content: "Current pricing information.",
    },
  ]);

  assert.deepEqual(
    result.claims[0].references.map((reference) => reference.id),
    ["W1", "W2"]
  );
});

test("reports unresolved reference IDs", () => {
  const associations = associateClaimsWithCitations(
    "Pricing changed [W5]."
  );

  const result = resolveClaimEvidence(associations, references);

  assert.deepEqual(result.unresolvedReferenceIds, ["W5"]);
  assert.deepEqual(result.claims[0].references, []);
});

test("preserves uncited claims", () => {
  const associations = associateClaimsWithCitations(
    "Pricing changed."
  );

  const result = resolveClaimEvidence(associations, references);

  assert.deepEqual(result.uncitedClaims, ["Pricing changed"]);
  assert.deepEqual(result.claims, []);
});

test("recognizes full-width citations", () => {
  const result = validateCitations(
    "PostgreSQL 19 was released in November 2026 【W1】.",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.deepEqual(result.citedReferenceIds, ["W1"]);
});

test("associates full-width citations with claims", () => {
  const result = associateClaimsWithCitations(
    "PostgreSQL 19 was released in November 2026 【W1】."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "PostgreSQL 19 was released in November 2026",
      citationIds: ["W1"],
    },
  ]);

  assert.deepEqual(result.uncitedClaims, []);
});

test("supports full-width historical citations", () => {
  const result = validateCitations(
    "The historical price was $40 【H1】.",
    references
  );

  assert.equal(result.referencesValid, true);
  assert.deepEqual(result.citedReferenceIds, ["H1"]);
});


test("associates citations placed after sentence punctuation", () => {
  const result = associateClaimsWithCitations(
    "You chose PostgreSQL as the database and Prisma as the ORM for Atlas. [C1]"
  );

  assert.deepEqual(result.claims, [
    {
      claim: "You chose PostgreSQL as the database and Prisma as the ORM for Atlas",
      citationIds: ["C1"],
    },
  ]);

  assert.deepEqual(result.uncitedClaims, []);
});

test("keeps trailing citations attached to the correct sentence", () => {
  const result = associateClaimsWithCitations(
    "You chose PostgreSQL [C1]. You selected Prisma [C2]."
  );

  assert.deepEqual(result.claims, [
    {
      claim: "You chose PostgreSQL",
      citationIds: ["C1"],
    },
    {
      claim: "You selected Prisma",
      citationIds: ["C2"],
    },
  ]);

  assert.deepEqual(result.uncitedClaims, []);
});

test("supports multiple citations after sentence punctuation", () => {
  const result = associateClaimsWithCitations(
    "You chose PostgreSQL. [M1] [C1]"
  );

  assert.deepEqual(result.claims, [
    {
      claim: "You chose PostgreSQL",
      citationIds: ["M1", "C1"],
    },
  ]);

  assert.deepEqual(result.uncitedClaims, []);
});

test("resolves evidence when citations follow sentence punctuation", () => {
  const associations = associateClaimsWithCitations(
    "You chose PostgreSQL. [M1]"
  );

  const result = resolveClaimEvidence(
    associations,
    references
  );

  assert.equal(result.claims.length, 1);
  assert.equal(
    result.claims[0].claim,
    "You chose PostgreSQL"
  );

  assert.deepEqual(
    result.claims[0].references.map((reference) => reference.id),
    ["M1"]
  );

  assert.deepEqual(result.uncitedClaims, []);
  assert.deepEqual(result.unresolvedReferenceIds, []);
});
