import type { MemoryCandidate } from "./schemas";

export function validateMemoryEvidence(
  candidate: MemoryCandidate,
  originalMessage: string
): { valid: boolean; reason?: string } {
  if (!originalMessage.includes(candidate.sourceQuote)) {
    return {
      valid: false,
      reason: "Source quote does not exist in the original message.",
    };
  }

  return { valid: true };
}