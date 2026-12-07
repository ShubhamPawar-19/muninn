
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
  it("blocks pricing when official pricing was requested but ownership is unverified", () => {
    const result = enforceVerifiedResponse({
      query: "Find the official pricing page and tell me the price.",
      content: "The plan costs $20 per user per month. [W1]",
      verification: verification("COMPLETED", [unsupportedPricingClaim]),
    });

    assert.equal(result.blocked, true);
    assert.equal(result.reason, "OFFICIAL_PRICING_UNVERIFIED");
    assert.doesNotMatch(result.content, /\$20/);
    assert.match(result.content, /couldn't verify/i);
  });

  it("blocks pricing when verification fails", () => {
    const result = enforceVerifiedResponse({
      query: "Give me official pricing.",
      content: "The plan costs $20 per user per month.",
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
      verification: verification("COMPLETED", []),
    });

    assert.equal(result.blocked, false);
    assert.equal(result.content, content);
  });
});
