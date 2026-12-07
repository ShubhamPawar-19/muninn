
export type VerificationStatus =
    | "SUPPORTED"
    | "PARTIALLY_SUPPORTED"
    | "UNSUPPORTED"
    | "INSUFFICIENT_EVIDENCE";

export type AttributionStatus =
    | "USER_CONFIRMED"
    | "ASSISTANT_RECOMMENDATION"
    | "EXTERNAL_FACT"
    | "UNCONFIRMED"
    | "NOT_APPLICABLE";

export interface VerifiedClaim {
    claim: string;
    referenceIds: string[];
    status: VerificationStatus;
    attribution: AttributionStatus;
    explanation: string;
}

export interface ClaimVerificationResult {
    status: "COMPLETED" | "FAILED" | "NOT_RUN";
    semanticSupportVerified: boolean;
    claims: VerifiedClaim[];
}
