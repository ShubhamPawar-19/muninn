import assert from "node:assert/strict";
import test from "node:test";

import { associateClaimsWithCitations } from "@/lib/ai/citations";
import { assessCitationCompliance } from "./citation-compliance";

test("marks fully cited claims compliant", () => {
  const result = assessCitationCompliance(
    associateClaimsWithCitations(
      "PostgreSQL is relational [W1]. HubSpot offers CRM tools [W2]."
    )
  );

  assert.deepEqual(result, {
    status: "COMPLIANT",
    citedClaimCount: 2,
    uncitedClaimCount: 0,
  });
});

test("marks mixed cited and uncited claims partial", () => {
  const result = assessCitationCompliance(
    associateClaimsWithCitations(
      "PostgreSQL is relational [W1]. HubSpot offers CRM tools."
    )
  );

  assert.deepEqual(result, {
    status: "PARTIAL",
    citedClaimCount: 1,
    uncitedClaimCount: 1,
  });
});

test("marks entirely uncited claims non-compliant", () => {
  const result = assessCitationCompliance(
    associateClaimsWithCitations(
      "PostgreSQL is relational. HubSpot offers CRM tools."
    )
  );

  assert.deepEqual(result, {
    status: "NON_COMPLIANT",
    citedClaimCount: 0,
    uncitedClaimCount: 2,
  });
});

test("handles responses without recognizable claims", () => {
  const result = assessCitationCompliance(
    associateClaimsWithCitations("")
  );

  assert.deepEqual(result, {
    status: "NO_CLAIMS",
    citedClaimCount: 0,
    uncitedClaimCount: 0,
  });
});
