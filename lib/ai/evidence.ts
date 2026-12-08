
import type {
    MessageRole,
    ResearchSourceKind,
} from "@prisma/client";

import type { RetrievedEvidence } from "@/lib/retrieval/types";

export interface EvidenceReference {
    id: string;
    type: "memory" | "conversation" | "web";
    title: string;
    url?: string;
    content: string;
    officialOwnershipVerified?: boolean;

    // Original conversation and memory provenance.
    sourceRole?: MessageRole;
    sourceMessageId?: string;
    sourceQuote?: string;

    // Web-source provenance.
    vendorName?: string | null;
    sourceKind?: ResearchSourceKind;
}

export interface FormattedEvidence {
    content: string;
    references: EvidenceReference[];
}

const MAX_MEMORY_ITEMS = 10;
const MAX_CONVERSATION_MESSAGES = 20;
const MAX_WEB_RESULTS = 20;
const MAX_CONTENT_LENGTH = 3000;

function truncate(value: string, maxLength = MAX_CONTENT_LENGTH) {
    return value.length > maxLength
        ? `${value.slice(0, maxLength)}...`
        : value;
}

export function formatRetrievedEvidence(
    evidence: RetrievedEvidence
): FormattedEvidence {
    const references: EvidenceReference[] = [];

    const memories = evidence.memories
        .slice(0, MAX_MEMORY_ITEMS)
        .map((memory, index) => {
            const id = `M${index + 1}`;

            references.push({
                id,
                type: "memory",
                title: memory.type,
                content: truncate(memory.content),
                sourceRole: memory.sourceMessage.role,
                sourceMessageId: memory.sourceMessage.id,
                sourceQuote: memory.sourceQuote
                    ? truncate(memory.sourceQuote)
                    : undefined,
            });

            return {
                id,
                type: memory.type,
                content: truncate(memory.content),
                sourceQuote: memory.sourceQuote
                    ? truncate(memory.sourceQuote)
                    : null,
                sourceMessage: {
                    id: memory.sourceMessage.id,
                    role: memory.sourceMessage.role,
                    content: truncate(memory.sourceMessage.content),
                    createdAt: memory.sourceMessage.createdAt.toISOString(),
                },
                occurredAt: memory.occurredAt?.toISOString() ?? null,
                confidence: memory.confidence,
            };
        });

    const conversationCitationIds = new Map<string, string>();

    const conversations = evidence.conversationContext
        .slice(0, MAX_CONVERSATION_MESSAGES)
        .map((message, index) => {
            const id = `C${index + 1}`;

            conversationCitationIds.set(message.id, id);

            references.push({
                id,
                type: "conversation",
                title: `${message.role} message`,
                content: truncate(message.content),
                sourceRole: message.role,
                sourceMessageId: message.id,
                sourceQuote: truncate(message.content),
            });

            return {
                id,
                messageId: message.id,
                role: message.role,
                content: truncate(message.content),
                createdAt: message.createdAt.toISOString(),
            };
        });

    const webCitationIds = new Map<string, string>();

    const webResults: Array<{
        id: string;
        title: string;
        url: string;
        content: string;
        score: number;
        publishedDate: string | null;
        vendorName: string | null;
        sourceKind: ResearchSourceKind;
    }> = [];

    evidence.webResults
        .slice(0, MAX_WEB_RESULTS)
        .forEach((result) => {
            // Reuse the existing citation for duplicate URLs.
            if (webCitationIds.has(result.url)) {
                return;
            }

            const id = `W${webResults.length + 1}`;
            const vendorName = result.vendorName ?? null;
            const sourceKind = result.sourceKind ?? "UNVERIFIED";

            webCitationIds.set(result.url, id);

            references.push({
                id,
                type: "web",
                title: result.title,
                url: result.url,
                content: truncate(result.content),
                vendorName,
                sourceKind,
                officialOwnershipVerified:
                    result.officialOwnershipVerified === true,
            });

            webResults.push({
                id,
                title: truncate(result.title, 300),
                url: result.url,
                content: truncate(result.content),
                score: result.score,
                publishedDate: result.publishedDate,
                vendorName,
                sourceKind,
            });
        });

    const historicalEntities = evidence.historicalEntities.map(
        (entity) => ({
            name: entity.name,
            sourceMessageId: entity.sourceMessageId,
            sourceCitationId:
                conversationCitationIds.get(entity.sourceMessageId) ?? null,
            sourceRole: entity.sourceRole,
            sourceQuote: entity.sourceQuote,
            sourceCreatedAt: entity.sourceCreatedAt.toISOString(),
            observations: entity.observations.map((observation) => ({
                type: observation.type,
                value: observation.value,
                sourceQuote: observation.sourceQuote,
                planName: observation.planName,
                currency: observation.currency,
                billingInterval: observation.billingInterval,
                seatCount: observation.seatCount,
            })),
        })
    );

    const historicalResearch = evidence.historicalResearch.map(
        (research) => ({
            entityName: research.entityName,
            sourceMessageId: research.sourceMessageId,
            sourceCitationId:
                conversationCitationIds.get(research.sourceMessageId) ?? null,
            sourceRole: research.sourceRole,
            sourceCreatedAt: research.sourceCreatedAt.toISOString(),
            queryType: research.queryType,
            query: research.query,
            responseTime: research.responseTime,
            error: research.error,
            results: research.results.flatMap((result) => {
                const citationId = webCitationIds.get(result.url);

                if (!citationId) {
                    return [];
                }

                return [{
                    citationId,
                    title: result.title,
                    url: result.url,
                    content: truncate(result.content),
                    publishedDate: result.publishedDate,
                }];
            }),
        })
    );

    // Give persisted historical sources their own citation namespace.
    // Their original W1/W2 IDs are retained as provenance only.
    let historicalCitationIndex = 0;

    const historicalObservations = evidence.historicalObservations.map(
        (researchRun) => ({
            researchRunId: researchRun.id,
            query: researchRun.query,
            status: researchRun.status,
            startedAt: researchRun.startedAt?.toISOString() ?? null,
            completedAt: researchRun.completedAt?.toISOString() ?? null,
            error: researchRun.error,
            createdAt: researchRun.createdAt.toISOString(),
            sourceMessage: {
                id: researchRun.message.id,
                role: researchRun.message.role,
                createdAt: researchRun.message.createdAt.toISOString(),
            },
            sources: researchRun.sources.map((source) => {
                const citationId =
                    source.observations.length > 0
                        ? `H${++historicalCitationIndex}`
                        : null;

                const evidenceQuotes = [
                    ...new Set(
                        source.observations.map(
                            (observation) => observation.evidenceQuote
                        )
                    ),
                ];

                if (citationId) {
                    references.push({
                        id: citationId,
                        type: "web",
                        title: source.title ?? source.domain ?? source.url,
                        url: source.url,
                        content: truncate(evidenceQuotes.join("\n")),
                    });
                }

                return {
                    id: source.id,
                    citationId,
                    originalCitationId: source.citationId,
                    title: source.title,
                    url: source.url,
                    domain: source.domain,
                    publishedAt: source.publishedAt?.toISOString() ?? null,
                    retrievedAt: source.retrievedAt.toISOString(),
                    observations: source.observations.map((observation) => ({
                        id: observation.id,
                        entity: observation.entity,
                        category: observation.category,
                        attribute: observation.attribute,
                        value: observation.value,
                        numericValue:
                            observation.numericValue?.toString() ?? null,
                        currency: observation.currency,
                        unit: observation.unit,
                        plan: observation.plan,
                        conditions: observation.conditions,
                        details: observation.details,
                        evidenceQuote: observation.evidenceQuote,
                        observedAt: observation.observedAt.toISOString(),
                        createdAt: observation.createdAt.toISOString(),
                    })),
                };
            }),
        })
    );

    const payload = {
        searchStatus: evidence.webSearchStatus,
        memories,
        conversations,
        historicalEntities,
        historicalResearch,
        historicalObservations,
        webResults,
    };

    return {
        content: JSON.stringify(payload, null, 2),
        references,
    };
}
