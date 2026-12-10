import type { ClaimAssociationResult } from "@/lib/ai/citations";

export type CitationComplianceStatus =
  | "COMPLIANT"
  | "PARTIAL"
  | "NON_COMPLIANT"
  | "NO_CLAIMS";

export interface CitationComplianceResult {
  status: CitationComplianceStatus;
  citedClaimCount: number;
  uncitedClaimCount: number;
}

/**
 * Reports whether sentence-level claim associations contain citations.
 *
 * This is diagnostic only. It does not establish that a sentence is factual
 * or that a citation semantically supports its claim.
 */
export function assessCitationCompliance(
  associations: ClaimAssociationResult
): CitationComplianceResult {
  const citedClaimCount = associations.claims.length;
  const uncitedClaimCount = associations.uncitedClaims.length;

  if (citedClaimCount === 0 && uncitedClaimCount === 0) {
    return {
      status: "NO_CLAIMS",
      citedClaimCount,
      uncitedClaimCount,
    };
  }

  if (uncitedClaimCount === 0) {
    return {
      status: "COMPLIANT",
      citedClaimCount,
      uncitedClaimCount,
    };
  }

  if (citedClaimCount === 0) {
    return {
      status: "NON_COMPLIANT",
      citedClaimCount,
      uncitedClaimCount,
    };
  }

  return {
    status: "PARTIAL",
    citedClaimCount,
    uncitedClaimCount,
  };
}
