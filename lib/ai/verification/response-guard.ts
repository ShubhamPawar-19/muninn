
import type { ClaimVerificationResult } from "./schemas";

interface EnforceVerifiedResponseInput {
  query: string;
  content: string;
  verification: ClaimVerificationResult;
}

interface EnforcedResponse {
  content: string;
  blocked: boolean;
  reason: "OFFICIAL_PRICING_UNVERIFIED" | null;
}

function requestsOfficialSource(query: string): boolean {
  return /\b(?:official|officially|from the vendor|vendor website|vendor's website|official website|official pricing|official source)\b/i.test(
    query
  );
}

function containsPricingClaim(content: string): boolean {
  return (
    /\b(?:costs?|priced at|starting at|per user|per seat|monthly price|annual price|plan price|pricing|price)\b/i.test(
      content
    ) ||
    /(?:[$₹€£]\s?\d|\b(?:USD|INR|EUR|GBP)\s?\d)/i.test(content)
  );
}

export function enforceVerifiedResponse({
  query,
  content,
  verification,
}: EnforceVerifiedResponseInput): EnforcedResponse {
  const officialSourceRequested = requestsOfficialSource(query);
  const pricingClaimPresent = containsPricingClaim(content);

  if (!officialSourceRequested || !pricingClaimPresent) {
    return {
      content,
      blocked: false,
      reason: null,
    };
  }

  const pricingClaims = verification.claims.filter((claim) =>
    containsPricingClaim(claim.claim)
  );

  const allPricingClaimsVerified =
    verification.status === "COMPLETED" &&
    pricingClaims.length > 0 &&
    pricingClaims.every((claim) => claim.status === "SUPPORTED");

  if (allPricingClaimsVerified) {
    return {
      content,
      blocked: false,
      reason: null,
    };
  }

  return {
    content:
      "I couldn't verify the requested pricing from an independently verified official source. The available evidence may include third-party information, so I won't present those prices as official. If you can share the vendor's official pricing page, I can help verify and calculate the costs.",
    blocked: true,
    reason: "OFFICIAL_PRICING_UNVERIFIED",
  };
}
