import type { ResearchObservationCandidate } from "./schemas";

export function validateObservationEvidence(
  candidate: ResearchObservationCandidate,
  sourceContent: string
): { valid: boolean; reason?: string } {
  if (!sourceContent.includes(candidate.evidenceQuote)) {
    return {
      valid: false,
      reason: "Evidence quote does not exist in the original web source.",
    };
  }

  return { valid: true };
}
