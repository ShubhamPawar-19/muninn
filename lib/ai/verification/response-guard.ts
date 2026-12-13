
import type { ClaimVerificationResult } from "./schemas";
import { isPricingClaim } from "./pricing";

interface EnforceVerifiedResponseInput {
  query: string;
  content: string;
  verification: ClaimVerificationResult;
  uncitedClaims: string[];
}

interface EnforcedResponse {
  content: string;
  blocked: boolean;
  reason: "OFFICIAL_PRICING_UNVERIFIED" | null;
}

const PRICING_LIMITATION =
  "I couldn't independently verify all requested pricing from official vendor sources, so I have excluded unverified prices.";

function requestsOfficialSource(query: string): boolean {
  return /\b(?:official|officially|from the vendor|vendor website|vendor's website|official website|official pricing|official source)\b/i.test(
    query
  );
}

function buildSupportedResponse(
  verification: ClaimVerificationResult
): string {
  if (verification.status !== "COMPLETED") {
    return PRICING_LIMITATION;
  }

  const supportedClaims = verification.claims.filter(
    (claim) =>
      claim.status === "SUPPORTED" &&
      claim.referenceIds.length > 0
  );

  const sentences = supportedClaims.map((claim) => {
    const punctuation = claim.claim.match(/[.!?]+$/)?.[0] ?? ".";
    const text = claim.claim.replace(/[.!?]+$/, "").trim();
    const citations = claim.referenceIds
      .map((id) => `[${id}]`)
      .join(" ");

    return `${text} ${citations}${punctuation}`;
  });

  if (sentences.length === 0) {
    return PRICING_LIMITATION;
  }

  return `${sentences.join("\n\n")}\n\n${PRICING_LIMITATION}`;
}

export function enforceVerifiedResponse({
  query,
  content,
  verification,
  uncitedClaims,
}: EnforceVerifiedResponseInput): EnforcedResponse {
  const officialSourceRequested = requestsOfficialSource(query);
  const pricingClaimPresent = isPricingClaim(content);

  if (!officialSourceRequested || !pricingClaimPresent) {
    return {
      content,
      blocked: false,
      reason: null,
    };
  }

  // An uncited pricing claim cannot be considered verified.
  const hasUnverifiedUncitedPricing = uncitedClaims.some(
    (claim) => isPricingClaim(claim)
  );

  const pricingClaims = verification.claims.filter((claim) =>
    isPricingClaim(claim.claim)
  );

  const allPricingClaimsVerified =
    verification.status === "COMPLETED" &&
    pricingClaims.length > 0 &&
    !hasUnverifiedUncitedPricing &&
    pricingClaims.every((claim) => claim.status === "SUPPORTED");

  if (allPricingClaimsVerified) {
    return {
      content,
      blocked: false,
      reason: null,
    };
  }

  return {
    content: buildSupportedResponse(verification),
    blocked: true,
    reason: "OFFICIAL_PRICING_UNVERIFIED",
  };
}
