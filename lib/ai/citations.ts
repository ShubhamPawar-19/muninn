
import type { EvidenceReference } from "./evidence";

export interface CitationValidation {
    referencesValid: boolean;
    citedReferenceIds: string[];
    invalidReferenceIds: string[];
}

export interface ClaimCitation {
    claim: string;
    citationIds: string[];
}

export interface ClaimAssociationResult {
    claims: ClaimCitation[];
    uncitedClaims: string[];
}

export interface ClaimEvidence {
    claim: string;
    references: EvidenceReference[];
}

export interface ClaimEvidenceResult {
    claims: ClaimEvidence[];
    uncitedClaims: string[];
    unresolvedReferenceIds: string[];
}

const CITATION_PATTERN = /(?:\[([HMCW]\d+)\]|【([HMCW]\d+)】)/g;

function getCitationId(match: RegExpMatchArray): string {
    return match[1] ?? match[2];
}

export function validateCitations(
    answer: string,
    references: EvidenceReference[]
): CitationValidation {
    const availableIds = new Set(
        references.map((reference) => reference.id)
    );

    const citedIds = new Set<string>();

    for (const match of answer.matchAll(CITATION_PATTERN)) {
        citedIds.add(getCitationId(match));
    }

    const citedReferenceIds = [...citedIds];

    const invalidReferenceIds = citedReferenceIds.filter(
        (id) => !availableIds.has(id)
    );

    return {
        referencesValid: invalidReferenceIds.length === 0,
        citedReferenceIds,
        invalidReferenceIds,
    };
}

export function associateClaimsWithCitations(
    answer: string
): ClaimAssociationResult {
    const claims: ClaimCitation[] = [];
    const uncitedClaims: string[] = [];

    // Normalize citations placed after sentence-ending punctuation.
    // Example: "PostgreSQL was selected. [C1]"
    // Becomes:  "PostgreSQL was selected [C1]."
    //
    // This keeps citations attached to their corresponding claims
    // before sentence splitting takes place.
    const normalizedAnswer = answer.replace(
        /([.!?])\s*((?:(?:\[[HMCW]\d+\]|【[HMCW]\d+】)\s*)+)/g,
        "$2$1"
    );

    const sentences = normalizedAnswer
        .replace(
            /\b(?:U\.S|U\.K|e\.g|i\.e|Mr|Mrs|Ms|Dr|Prof)\.(?=\s)/gi,
            (match) => match.replace(/\./g, "<PERIOD>")
        )
        .split(/(?<=[.!?])\s+/)
        .map((sentence) =>
            sentence.replace(/<PERIOD>/g, ".").trim()
        )
        .filter(Boolean);

    for (const sentence of sentences) {
        const citationIds = [
            ...new Set(
                [...sentence.matchAll(CITATION_PATTERN)].map(
                    (match) => getCitationId(match)
                )
            ),
        ];

        const claim = sentence
            .replace(CITATION_PATTERN, "")
            .replace(/\s+([.,!?;:])/g, "$1")
            .replace(/\s+/g, " ")
            .replace(/[.!?]+$/, "")
            .trim();

        if (!claim) {
            continue;
        }

        if (citationIds.length === 0) {
            uncitedClaims.push(
                claim.replace(/[.!?]+$/, "").trim()
            );
            continue;
        }

        claims.push({
            claim,
            citationIds,
        });
    }

    return {
        claims,
        uncitedClaims,
    };
}

export function resolveClaimEvidence(
    associations: ClaimAssociationResult,
    references: EvidenceReference[]
): ClaimEvidenceResult {
    const referencesById = new Map(
        references.map((reference) => [
            reference.id,
            reference,
        ])
    );

    const unresolvedReferenceIds = new Set<string>();

    const claims = associations.claims.map((item) => {
        const resolvedReferences = item.citationIds.flatMap((id) => {
            const reference = referencesById.get(id);

            if (!reference) {
                unresolvedReferenceIds.add(id);
                return [];
            }

            return [reference];
        });

        return {
            claim: item.claim,
            references: resolvedReferences,
        };
    });

    return {
        claims,
        uncitedClaims: associations.uncitedClaims,
        unresolvedReferenceIds: [...unresolvedReferenceIds],
    };
}
