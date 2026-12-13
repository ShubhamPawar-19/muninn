
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { enforceVerifiedResponse } from "./response-guard";
import type { ClaimVerificationResult } from "./schemas";

function verification(
  status: ClaimVerificationResult["status"],
  claims: ClaimVerificationResult["claims"]
): ClaimVerificationResult {
  return {
    status,
    semanticSupportVerified: false,
    claims,
  };
}

const supportedPricingClaim = {
  claim: "The plan costs $20 per user per month.",
  referenceIds: ["W1"],
  status: "SUPPORTED" as const,
  attribution: "EXTERNAL_FACT" as const,
  explanation: "Supported by independently verified official evidence.",
};

const unsupportedPricingClaim = {
  ...supportedPricingClaim,
  status: "INSUFFICIENT_EVIDENCE" as const,
  explanation: "Official source ownership could not be verified.",
};

describe("enforceVerifiedResponse", () => {
  it("preserves supported non-pricing claims when official pricing is unverified", () => {
    const result = enforceVerifiedResponse({
      query: "Compare features and official pricing.",
      content:
        "The CRM supports automation. [W1] The plan costs $20 per user. [W2]",
      uncitedClaims: [],
      verification: verification("COMPLETED", [
        {
          claim: "The CRM supports automation",
          referenceIds: ["W1"],
          status: "SUPPORTED",
          attribution: "EXTERNAL_FACT",
          explanation: "Directly supported.",
        },
        {
          claim: "The plan costs $20 per user",
          referenceIds: ["W2"],
          status: "INSUFFICIENT_EVIDENCE",
          attribution: "UNCONFIRMED",
          explanation: "Official ownership is unverified.",
        },
      ]),
    });

    assert.equal(result.blocked, true);
    assert.match(result.content, /supports automation/);
    assert.match(result.content, /\[W1\]/);
    assert.doesNotMatch(result.content, /\$20/);
    assert.match(result.content, /couldn't independently verify/i);
  });

  it("blocks an uncited pricing claim even when cited claims are supported", () => {
    const result = enforceVerifiedResponse({
      query: "Compare features and official pricing.",
      content:
        "The CRM supports automation. [W1] Annual billing costs $180.",
      uncitedClaims: ["Annual billing costs $180."],
      verification: verification("COMPLETED", [
        {
          claim: "The CRM supports automation",
          referenceIds: ["W1"],
          status: "SUPPORTED",
          attribution: "EXTERNAL_FACT",
          explanation: "Directly supported.",
        },
      ]),
    });

    assert.equal(result.blocked, true);
    assert.equal(result.reason, "OFFICIAL_PRICING_UNVERIFIED");
    assert.match(result.content, /supports automation/);
    assert.doesNotMatch(result.content, /\$180/);
    assert.match(result.content, /couldn't independently verify/i);
  });

  it("does not preserve claims when verification fails", () => {
    const result = enforceVerifiedResponse({
      query: "Find official pricing.",
      content: "The CRM supports automation. [W1] It costs $20. [W2]",
      uncitedClaims: [],
      verification: verification("FAILED", [
        {
          claim: "The CRM supports automation",
          referenceIds: ["W1"],
          status: "SUPPORTED",
          attribution: "EXTERNAL_FACT",
          explanation: "Previously evaluated.",
        },
      ]),
    });

    assert.equal(result.blocked, true);
    assert.doesNotMatch(result.content, /supports automation/);
    assert.doesNotMatch(result.content, /\$20/);
    assert.match(result.content, /couldn't independently verify/i);
  });

  it("blocks pricing when official pricing was requested but ownership is unverified", () => {
    const result = enforceVerifiedResponse({
      query: "Find the official pricing page and tell me the price.",
      content: "The plan costs $20 per user per month. [W1]",
      uncitedClaims: [],
      verification: verification("COMPLETED", [unsupportedPricingClaim]),
    });

    assert.equal(result.blocked, true);
    assert.equal(result.reason, "OFFICIAL_PRICING_UNVERIFIED");
    assert.doesNotMatch(result.content, /\$20/);
    assert.match(result.content, /couldn't independently verify/i);
  });

  it("blocks pricing when verification fails", () => {
    const result = enforceVerifiedResponse({
      query: "Give me official pricing.",
      content: "The plan costs $20 per user per month.",
      uncitedClaims: ["The plan costs $20 per user per month."],
      verification: verification("FAILED", []),
    });

    assert.equal(result.blocked, true);
    assert.doesNotMatch(result.content, /\$20/);
  });

  it("allows pricing when every pricing claim is supported", () => {
    const content = "The plan costs $20 per user per month. [W1]";

    const result = enforceVerifiedResponse({
      query: "Find the official pricing.",
      content,
      uncitedClaims: [],
      verification: verification("COMPLETED", [supportedPricingClaim]),
    });

    assert.equal(result.blocked, false);
    assert.equal(result.content, content);
  });

  it("does not block ordinary pricing questions", () => {
    const content = "A third-party source reports a price of $20 per user.";

    const result = enforceVerifiedResponse({
      query: "How much does this product cost?",
      content,
      uncitedClaims: [],
      verification: verification("COMPLETED", [unsupportedPricingClaim]),
    });

    assert.equal(result.blocked, false);
    assert.equal(result.content, content);
  });

  it("does not block official-source questions without pricing claims", () => {
    const content = "The vendor's official website is example.com.";

    const result = enforceVerifiedResponse({
      query: "Find the official website.",
      content,
      uncitedClaims: [],
      verification: verification("COMPLETED", []),
    });

    assert.equal(result.blocked, false);
    assert.equal(result.content, content);
  });
});
