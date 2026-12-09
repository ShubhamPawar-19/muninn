import type {
    MessageRole,
    ResearchSourceKind,
} from "@prisma/client";

import type { ResearchDimension } from "@/lib/search/types";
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
    researchDimension?: ResearchDimension | null;
    researchDimensions?: ResearchDimension[];
}

export interface FormattedEvidence {
    content: string;
    references: EvidenceReference[];
}

const MAX_MEMORY_ITEMS = 8;
const MAX_CONVERSATION_MESSAGES = 10;
const MAX_WEB_RESULTS = 10;
const MAX_CONTENT_LENGTH = 1800;

const MAX_HISTORICAL_ENTITIES = 8;
const MAX_ENTITY_OBSERVATIONS = 5;

const MAX_HISTORICAL_RESEARCH_RUNS = 5;
const MAX_RESEARCH_RESULTS = 3;

const MAX_HISTORICAL_OBSERVATION_RUNS = 5;
const MAX_HISTORICAL_SOURCES_PER_RUN = 4;
const MAX_OBSERVATIONS_PER_SOURCE = 4;

const MAX_EVIDENCE_QUOTE_LENGTH = 800;

function truncate(value: string, maxLength = MAX_CONTENT_LENGTH): string {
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
                    ? truncate(
                        memory.sourceQuote,
                        MAX_EVIDENCE_QUOTE_LENGTH
                    )
                    : undefined,
            });

            return {
                id,
                type: memory.type,
                content: truncate(memory.content),
                sourceQuote: memory.sourceQuote
                    ? truncate(
                        memory.sourceQuote,
                        MAX_EVIDENCE_QUOTE_LENGTH
                    )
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
            const content = truncate(message.content);

            conversationCitationIds.set(message.id, id);

            references.push({
                id,
                type: "conversation",
                title: `${message.role} message`,
                content,
                sourceRole: message.role,
                sourceMessageId: message.id,
                sourceQuote: content,
            });

            return {
                id,
                messageId: message.id,
                role: message.role,
                content,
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
        researchDimension: ResearchDimension | null;
        researchDimensions: ResearchDimension[];
    }> = [];

    evidence.webResults
        .slice(0, MAX_WEB_RESULTS)
        .forEach((result) => {
            const researchDimension = result.researchDimension ?? null;

            // Reuse the citation for duplicate URLs, while retaining every
            // research dimension for which the URL was returned.
            const existingCitationId = webCitationIds.get(result.url);

            if (existingCitationId) {
                const existingReference = references.find(
                    (reference) => reference.id === existingCitationId
                );
                const existingResult = webResults.find(
                    (webResult) => webResult.id === existingCitationId
                );

                if (researchDimension) {
                    if (existingReference) {
                        const dimensions = new Set(
                            existingReference.researchDimensions ?? []
                        );
                        dimensions.add(researchDimension);
                        existingReference.researchDimensions = [...dimensions];
                    }

                    if (existingResult) {
                        const dimensions = new Set(
                            existingResult.researchDimensions
                        );
                        dimensions.add(researchDimension);
                        existingResult.researchDimensions = [...dimensions];
                    }
                }

                return;
            }

            const id = `W${webResults.length + 1}`;
            const vendorName = result.vendorName ?? null;
            const sourceKind = result.sourceKind ?? "UNVERIFIED";
            const title = truncate(result.title, 300);
            const content = truncate(result.content);
            const researchDimensions = researchDimension
                ? [researchDimension]
                : [];

            webCitationIds.set(result.url, id);

            references.push({
                id,
                type: "web",
                title,
                url: result.url,
                content,
                vendorName,
                sourceKind,
                officialOwnershipVerified:
                    result.officialOwnershipVerified === true,
                researchDimension,
                researchDimensions,
            });

            webResults.push({
                id,
                title,
                url: result.url,
                content,
                score: result.score,
                publishedDate: result.publishedDate,
                vendorName,
                sourceKind,
                researchDimension,
                researchDimensions,
            });
        });

    const historicalEntities = evidence.historicalEntities
        .slice(0, MAX_HISTORICAL_ENTITIES)
        .map((entity) => ({
            name: truncate(entity.name, 300),
            sourceMessageId: entity.sourceMessageId,
            sourceCitationId:
                conversationCitationIds.get(entity.sourceMessageId) ?? null,
            sourceRole: entity.sourceRole,
            sourceQuote: truncate(
                entity.sourceQuote,
                MAX_EVIDENCE_QUOTE_LENGTH
            ),
            sourceCreatedAt: entity.sourceCreatedAt.toISOString(),
            observations: entity.observations
                .slice(0, MAX_ENTITY_OBSERVATIONS)
                .map((observation) => ({
                    type: observation.type,
                    value: truncate(
                        observation.value,
                        MAX_EVIDENCE_QUOTE_LENGTH
                    ),
                    sourceQuote: truncate(
                        observation.sourceQuote,
                        MAX_EVIDENCE_QUOTE_LENGTH
                    ),
                    planName: observation.planName,
                    currency: observation.currency,
                    billingInterval: observation.billingInterval,
                    seatCount: observation.seatCount,
                })),
        }));

    const historicalResearch = evidence.historicalResearch
        .slice(0, MAX_HISTORICAL_RESEARCH_RUNS)
        .map((research) => ({
            entityName: truncate(research.entityName, 300),
            sourceMessageId: research.sourceMessageId,
            sourceCitationId:
                conversationCitationIds.get(research.sourceMessageId) ?? null,
            sourceRole: research.sourceRole,
            sourceCreatedAt: research.sourceCreatedAt.toISOString(),
            queryType: research.queryType,
            query: truncate(research.query, 500),
            responseTime: research.responseTime,
            error: research.error
                ? truncate(research.error, 500)
                : null,
            results: research.results
                .slice(0, MAX_RESEARCH_RESULTS)
                .flatMap((result) => {
                    const citationId = webCitationIds.get(result.url);

                    if (!citationId) {
                        return [];
                    }

                    return [{
                        citationId,
                        title: truncate(result.title, 300),
                        url: result.url,
                        content: truncate(result.content),
                        publishedDate: result.publishedDate,
                    }];
                }),
        }));

    // Give persisted historical sources their own citation namespace.
    // Their original W1/W2 IDs are retained as provenance only.
    let historicalCitationIndex = 0;

    const historicalObservations = evidence.historicalObservations
        .slice(0, MAX_HISTORICAL_OBSERVATION_RUNS)
        .map((researchRun) => ({
            researchRunId: researchRun.id,
            query: truncate(researchRun.query, 500),
            status: researchRun.status,
            startedAt: researchRun.startedAt?.toISOString() ?? null,
            completedAt: researchRun.completedAt?.toISOString() ?? null,
            error: researchRun.error
                ? truncate(researchRun.error, 500)
                : null,
            createdAt: researchRun.createdAt.toISOString(),
            sourceMessage: {
                id: researchRun.message.id,
                role: researchRun.message.role,
                createdAt: researchRun.message.createdAt.toISOString(),
            },
            sources: researchRun.sources
                .slice(0, MAX_HISTORICAL_SOURCES_PER_RUN)
                .map((source) => {
                    const selectedObservations = source.observations
                        .slice(0, MAX_OBSERVATIONS_PER_SOURCE);

                    const citationId =
                        selectedObservations.length > 0
                            ? `H${++historicalCitationIndex}`
                            : null;

                    const evidenceQuotes = [
                        ...new Set(
                            selectedObservations.map((observation) =>
                                truncate(
                                    observation.evidenceQuote,
                                    MAX_EVIDENCE_QUOTE_LENGTH
                                )
                            )
                        ),
                    ];

                    if (citationId) {
                        references.push({
                            id: citationId,
                            type: "web",
                            title: truncate(
                                source.title ?? source.domain ?? source.url,
                                300
                            ),
                            url: source.url,
                            content: truncate(evidenceQuotes.join("\n")),
                        });
                    }

                    return {
                        id: source.id,
                        citationId,
                        originalCitationId: source.citationId,
                        title: source.title
                            ? truncate(source.title, 300)
                            : null,
                        url: source.url,
                        domain: source.domain,
                        publishedAt:
                            source.publishedAt?.toISOString() ?? null,
                        retrievedAt: source.retrievedAt.toISOString(),
                        observations: selectedObservations.map(
                            (observation) => ({
                                id: observation.id,
                                entity: truncate(observation.entity, 300),
                                category: observation.category,
                                attribute: truncate(
                                    observation.attribute,
                                    300
                                ),
                                value: truncate(observation.value, 500),
                                numericValue:
                                    observation.numericValue?.toString() ??
                                    null,
                                currency: observation.currency,
                                unit: observation.unit,
                                plan: observation.plan
                                    ? truncate(observation.plan, 200)
                                    : null,
                                conditions: observation.conditions
                                    ? truncate(observation.conditions, 500)
                                    : null,
                                details: observation.details == null
                                    ? null
                                    : typeof observation.details === "string"
                                        ? truncate(observation.details, 500)
                                        : observation.details,
                                evidenceQuote: truncate(
                                    observation.evidenceQuote,
                                    MAX_EVIDENCE_QUOTE_LENGTH
                                ),
                                observedAt:
                                    observation.observedAt.toISOString(),
                                createdAt:
                                    observation.createdAt.toISOString(),
                            })
                        ),
                    };
                }),
        }));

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
