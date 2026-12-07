
import { llm, type LLMProvider } from "@/lib/ai";
import type { ClaimEvidence } from "@/lib/ai/citations";

import type {
    AttributionStatus,
    ClaimVerificationResult,
    VerificationStatus,
    VerifiedClaim,
} from "./schemas";

const MAX_CLAIMS = 12;
const MAX_REFERENCES_PER_CLAIM = 4;
const MAX_EVIDENCE_LENGTH = 1800;
const MAX_CLAIM_LENGTH = 1000;

interface ModelVerification {
    index: number;
    status: VerificationStatus;
    attribution: AttributionStatus;
    explanation: string;
}

const USER_ATTRIBUTION_PATTERNS = [
    /\b(?:you|the user)\s+(?:(?:have|had)\s+)?(?:chose|chosen|choose|selected|select|decided|prefer|preferred|rejected|avoided|planned|intend|intended|said|mentioned|asked|built|used)\b/i,
    /\b(?:you|the user)\s+(?:are|were)\s+(?:using|building|working with)\b/i,
    /\byour\s+(?:decision|choice|preference|plan|intention|stack|project|setup)\b/i,
    /\b(?:the user's|your)\s+(?:selected|chosen|preferred)\b/i,
];

function requiresUserAttribution(claim: string): boolean {
    return USER_ATTRIBUTION_PATTERNS.some((pattern) =>
        pattern.test(claim)
    );
}

function requiresOfficialSource(query: string): boolean {
    return /\b(?:official|officially|from the vendor|vendor website|vendor's website|official website|official pricing|official source)\b/i
        .test(query);
}

function isPricingClaim(claim: string): boolean {
    return (
        /\b(?:costs?|priced at|starting at|per user|per seat|monthly price|annual price|plan price|pricing|price)\b/i
            .test(claim) ||
        /(?:[$₹€£]\s?\d|\b(?:USD|INR|EUR|GBP)\s?\d)/i.test(claim)
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isVerificationStatus(
    value: unknown
): value is VerificationStatus {
    return (
        value === "SUPPORTED" ||
        value === "PARTIALLY_SUPPORTED" ||
        value === "UNSUPPORTED" ||
        value === "INSUFFICIENT_EVIDENCE"
    );
}

function isAttributionStatus(
    value: unknown
): value is AttributionStatus {
    return (
        value === "USER_CONFIRMED" ||
        value === "ASSISTANT_RECOMMENDATION" ||
        value === "EXTERNAL_FACT" ||
        value === "UNCONFIRMED" ||
        value === "NOT_APPLICABLE"
    );
}

function parseModelResponse(content: string): ModelVerification[] {
    const fencedJson = content.match(
        /```(?:json)?\s*([\s\S]*?)```/i
    );

    const candidate = fencedJson?.[1] ??
        content.slice(
            content.indexOf("{"),
            content.lastIndexOf("}") + 1
        );

    if (!candidate.trim()) {
        throw new Error("Verifier returned no JSON object.");
    }

    const parsed: unknown = JSON.parse(candidate);

    if (!isRecord(parsed) || !Array.isArray(parsed.results)) {
        throw new Error("Verifier returned an invalid result structure.");
    }

    return parsed.results.flatMap((item): ModelVerification[] => {
        if (
            !isRecord(item) ||
            typeof item.index !== "number" ||
            !Number.isInteger(item.index) ||
            !isVerificationStatus(item.status) ||
            !isAttributionStatus(item.attribution) ||
            typeof item.explanation !== "string"
        ) {
            return [];
        }

        return [{
            index: item.index,
            status: item.status,
            attribution: item.attribution,
            explanation: item.explanation.slice(0, 500),
        }];
    });
}

function makeResult(
    claims: VerifiedClaim[],
    status: ClaimVerificationResult["status"]
): ClaimVerificationResult {
    return {
        status,
        semanticSupportVerified:
            status === "COMPLETED" &&
            claims.length > 0 &&
            claims.every((claim) => claim.status === "SUPPORTED"),
        claims,
    };
}

function insufficientClaim(
    claim: ClaimEvidence,
    explanation: string
): VerifiedClaim {
    return {
        claim: claim.claim,
        referenceIds: claim.references.map((reference) => reference.id),
        status: "INSUFFICIENT_EVIDENCE",
        attribution: "UNCONFIRMED",
        explanation,
    };
}

function prepareEvidence(claim: ClaimEvidence) {
    return claim.references
        .slice(0, MAX_REFERENCES_PER_CLAIM)
        .map((reference) => ({
            id: reference.id,
            type: reference.type,
            title: reference.title,
            url: reference.url ?? null,
            content: reference.content.slice(0, MAX_EVIDENCE_LENGTH),
            sourceRole: reference.sourceRole ?? null,
            sourceMessageId: reference.sourceMessageId ?? null,
            sourceQuote: reference.sourceQuote?.slice(
                0,
                MAX_EVIDENCE_LENGTH
            ) ?? null,

            // Web-source provenance.
            vendorName: reference.vendorName ?? null,
            sourceKind: reference.sourceKind ?? null,
            officialOwnershipVerified:
                reference.officialOwnershipVerified === true,
        }));
}

const VERIFIER_SYSTEM_PROMPT = `
You are Muninn's evidence verification component.

Your task is to evaluate whether each claim is supported by its attached
evidence. Do not use outside knowledge. Use only the supplied evidence.

Return ONLY valid JSON in this exact structure:

{
  "results": [
    {
      "index": 0,
      "status": "SUPPORTED",
      "attribution": "USER_CONFIRMED",
      "explanation": "Short explanation."
    }
  ]
}

Allowed status values:
- SUPPORTED
- PARTIALLY_SUPPORTED
- UNSUPPORTED
- INSUFFICIENT_EVIDENCE

Allowed attribution values:
- USER_CONFIRMED
- ASSISTANT_RECOMMENDATION
- EXTERNAL_FACT
- UNCONFIRMED
- NOT_APPLICABLE

Rules:

1. SUPPORTED means the cited evidence directly supports the complete claim.
2. PARTIALLY_SUPPORTED means only part of the claim is supported.
3. UNSUPPORTED means the evidence does not support the claim or contradicts it.
4. INSUFFICIENT_EVIDENCE means the supplied evidence is inadequate to decide.
5. A source authored by ASSISTANT can prove what the assistant recommended or said.
   It cannot, by itself, prove what the user chose, accepted, preferred, or decided.
6. A USER-authored question does not prove that the user accepted an option.
7. Silence, lack of objection, or a later unrelated message does not establish acceptance.
8. USER_CONFIRMED requires direct USER-authored evidence that actually expresses
   the relevant decision, preference, statement, or action.
9. Web evidence can support external factual claims, not personal claims about
   what the user decided or experienced.
10. Do not infer facts from source titles alone. Evaluate the actual content.
11. Do not treat a memory summary as stronger than its original source quote.
12. If evidence conflicts, explain the conflict and do not mark the claim SUPPORTED.
13. Return exactly one result for each supplied index. Do not invent indices.
14. Keep explanations concise.
`;

export async function verifyClaims(
    claims: ClaimEvidence[],
    provider: LLMProvider = llm,
    userQuery = ""
): Promise<ClaimVerificationResult> {
    if (claims.length === 0) {
        return makeResult([], "NOT_RUN");
    }

    const officialSourceRequired = requiresOfficialSource(userQuery);

    const verifiedByIndex = new Map<number, VerifiedClaim>();

    const candidates: Array<{
        index: number;
        claim: string;
        evidence: ReturnType<typeof prepareEvidence>;
    }> = [];

    claims.forEach((claim, index) => {
        const referenceIds = claim.references.map(
            (reference) => reference.id
        );

        if (claim.references.length === 0) {
            verifiedByIndex.set(index, insufficientClaim(
                claim,
                "No resolved evidence was available for this claim."
            ));
            return;
        }

        // The user's original request can require official pricing evidence,
        // even when the generated claim does not say "official".
        const officialSourceRequiredForClaim =
            officialSourceRequired &&
            isPricingClaim(claim.claim);

        // Also protect claims that explicitly describe information as official.
        const claimExplicitlyRequiresOfficialSource =
            requiresOfficialSource(claim.claim);

        if (
            officialSourceRequiredForClaim ||
            claimExplicitlyRequiresOfficialSource
        ) {
            const hasVerifiedOfficialSource = claim.references.some(
                (reference) =>
                    reference.type === "web" &&
                    reference.officialOwnershipVerified === true
            );

            if (!hasVerifiedOfficialSource) {
                verifiedByIndex.set(index, {
                    claim: claim.claim,
                    referenceIds,
                    status: "INSUFFICIENT_EVIDENCE",
                    attribution: "UNCONFIRMED",
                    explanation:
                        "The claim requires an official source, but none of its cited web sources has independently verified ownership.",
                });
                return;
            }
        }

        if (requiresUserAttribution(claim.claim)) {
            const hasUserSource = claim.references.some(
                (reference) => reference.sourceRole === "USER"
            );

            if (!hasUserSource) {
                verifiedByIndex.set(index, {
                    claim: claim.claim,
                    referenceIds,
                    status: "UNSUPPORTED",
                    attribution: "UNCONFIRMED",
                    explanation:
                        "This claim attributes a decision or action to the user, but none of its cited sources is a user-authored message.",
                });
                return;
            }
        }

        if (index >= MAX_CLAIMS) {
            verifiedByIndex.set(index, insufficientClaim(
                claim,
                `Verification is limited to the first ${MAX_CLAIMS} claims.`
            ));
            return;
        }

        candidates.push({
            index,
            claim: claim.claim.slice(0, MAX_CLAIM_LENGTH),
            evidence: prepareEvidence(claim),
        });
    });

    if (candidates.length === 0) {
        const ordered = claims.map(
            (_, index) => verifiedByIndex.get(index)!
        );

        return makeResult(ordered, "COMPLETED");
    }

    try {
        const response = await provider.chat({
            messages: [
                {
                    role: "system",
                    content: VERIFIER_SYSTEM_PROMPT,
                },
                {
                    role: "user",
                    content: JSON.stringify({
                        instructions:
                            "Verify each claim only against its attached evidence.",
                        claims: candidates,
                    }),
                },
            ],
            temperature: 0,
            maxTokens: 1600,
        });

        const modelResults = parseModelResponse(response.content);
        const resultsByIndex = new Map(
            modelResults.map((result) => [result.index, result])
        );

        for (const candidate of candidates) {
            const originalClaim = claims[candidate.index];
            const modelResult = resultsByIndex.get(candidate.index);

            if (!modelResult) {
                verifiedByIndex.set(
                    candidate.index,
                    insufficientClaim(
                        originalClaim,
                        "The verifier did not return a result for this claim."
                    )
                );
                continue;
            }

            const userAttributionRequired = requiresUserAttribution(
                originalClaim.claim
            );

            const hasUserSource = originalClaim.references.some(
                (reference) => reference.sourceRole === "USER"
            );

            // The model cannot override this deterministic provenance check.
            if (
                userAttributionRequired &&
                (
                    !hasUserSource ||
                    modelResult.attribution !== "USER_CONFIRMED"
                )
            ) {
                verifiedByIndex.set(candidate.index, {
                    claim: originalClaim.claim,
                    referenceIds: originalClaim.references.map(
                        (reference) => reference.id
                    ),
                    status:
                        modelResult.status === "SUPPORTED"
                            ? "UNSUPPORTED"
                            : modelResult.status,
                    attribution: "UNCONFIRMED",
                    explanation:
                        modelResult.explanation +
                        " User attribution could not be confirmed from direct user-authored evidence.",
                });
                continue;
            }

            verifiedByIndex.set(candidate.index, {
                claim: originalClaim.claim,
                referenceIds: originalClaim.references.map(
                    (reference) => reference.id
                ),
                status: modelResult.status,
                attribution: modelResult.attribution,
                explanation: modelResult.explanation,
            });
        }

        const ordered = claims.map(
            (_, index) =>
                verifiedByIndex.get(index) ??
                insufficientClaim(
                    claims[index],
                    "The claim was not evaluated."
                )
        );

        return makeResult(ordered, "COMPLETED");
    } catch (error) {
        console.error("Muninn: claim verification failed:", error);

        const ordered = claims.map((claim, index) => {
            const existing = verifiedByIndex.get(index);

            if (existing) {
                return existing;
            }

            return insufficientClaim(
                claim,
                "Semantic verification was unavailable."
            );
        });

        return makeResult(ordered, "FAILED");
    }
}
