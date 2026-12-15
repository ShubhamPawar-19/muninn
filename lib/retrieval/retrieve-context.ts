import type {
    VendorResearchDimension,
} from "@/lib/search/product-discovery";
import { retrieveHistoricalResearch } from "@/lib/research-observations/retrieval";
import { webSearch } from "@/lib/search";
import { searchMemories } from "@/lib/memory/retrieval/search";
import { understandQuery } from "@/lib/memory/retrieval/query-understanding/understand";
import { searchConversations } from "@/lib/conversations/retrieval/search";
import { expandConversationContext } from "@/lib/conversations/retrieval/context";
import type {
    HistoricalResearchResult,
} from "@/lib/conversations/retrieval/historical-entities/search";
import type {
    WebSearchProvider,
    WebSearchResult,
} from "@/lib/search/types";
import {
    discoverProducts,
    researchDiscoveredProducts,
    researchVendors,
    isProductDiscoveryQuery,
} from "@/lib/search/product-discovery";
import { rankWebResults } from "@/lib/search/ranking";
import { buildResearchBrief } from "@/lib/research/brief/builder";
import type {
    RetrieveContextInput,
    RetrieveContextResult,
} from "./types";

import {
    planWebSearchQuery,
    planReleaseDetailsQuery,
} from "@/lib/search/query-planner";

import { discoverPostgresRelease } from "@/lib/search/release-discovery";

import { extractHistoricalEntities } from "@/lib/conversations/retrieval/historical-entities/extractor";
import { planHistoricalResearchQueries } from "@/lib/conversations/retrieval/historical-entities/query-planner";
import { executeHistoricalResearch } from "@/lib/conversations/retrieval/historical-entities/search";

import type { RetrievedMessage } from "@/lib/conversations/retrieval/types";

import {
    getHistoricalConversationCandidates,
} from "@/lib/conversations/retrieval/candidates";

import {
    selectRelevantHistoricalCandidates,
} from "@/lib/conversations/retrieval/candidates-selector";

const MEMORY_LIMIT = 10;
const CONVERSATION_LIMIT = 20;
const MAX_CONVERSATION_SEARCH_TERMS = 5;
const CONTEXT_MATCH_LIMIT = 10;

function calendarDateToUtc(
    dateString: string,
    timeZone: string
): Date {
    const [year, month, day] = dateString.split("-").map(Number);

    const targetUtc = Date.UTC(year, month - 1, day);
    let guess = targetUtc;

    const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    });

    for (let attempt = 0; attempt < 4; attempt++) {
        const parts = formatter.formatToParts(new Date(guess));
        const values = Object.fromEntries(
            parts.map((part) => [part.type, Number(part.value)])
        );

        const representedUtc = Date.UTC(
            values.year,
            values.month - 1,
            values.day,
            values.hour,
            values.minute,
            values.second
        );

        const difference = targetUtc - representedUtc;

        if (difference === 0) break;

        guess += difference;
    }

    return new Date(guess);
}

const MEMORY_QUERY_STOP_WORDS = new Set([
    "which", "what", "when", "where", "who", "why", "how",
    "did", "do", "does", "have", "has", "had",
    "i", "we", "you", "me", "my", "our", "your",
    "the", "a", "an", "is", "was", "were", "are",
    "to", "for", "of", "in", "on", "at", "about",
    "and", "or", "but", "with", "from", "by",
    "tell", "show", "find", "remember", "recall",
    "ask", "asked", "said", "discussed",
    "last", "this", "next", "ago",
    "did", "choose", "chosen",
]);

function buildMemoryQuery(
    entities: string[],
    searchTerms: string[]
): string {
    const combined = [...entities, ...searchTerms];

    return [...new Set(
        combined
            .map((term) => term.trim().toLowerCase())
            .filter(
                (term) =>
                    term.length > 1 &&
                    !MEMORY_QUERY_STOP_WORDS.has(term)
            )
    )].join(" ").slice(0, 500);
}

function hasStrongHistoricalMatch(
    messages: RetrievedMessage[],
    searchTerms: string[]
): boolean {
    if (messages.length === 0) {
        return false;
    }

    const meaningfulTerms = searchTerms.filter(
        (term) => term.length >= 3
    );

    if (meaningfulTerms.length === 0) {
        return false;
    }

    return messages.some((message) => {
        const contentTokens = new Set(
            message.content
                .toLowerCase()
                .match(/[\p{L}\p{N}]+(?:[+#.-][\p{L}\p{N}]+)*/gu) ?? []
        );

        const matchedTermCount = meaningfulTerms.filter(
            (term) => contentTokens.has(term.toLowerCase())
        ).length;

        return matchedTermCount >= Math.min(
            2,
            meaningfulTerms.length
        );
    });
}

const NON_VENDOR_ENTITY_NAMES = new Set([
    "starter", "professional", "enterprise", "free", "basic",
    "standard", "premium", "plus", "pro", "growth", "team", "i",
]);

function getProductResearchDimensions(
    query: string
): VendorResearchDimension[] {
    const dimensions: VendorResearchDimension[] = [];

    if (/\b(pricing|price|cost|billing|plans?)\b/i.test(query)) {
        dimensions.push("PRICING");
    }

    if (/\b(features?|capabilities)\b/i.test(query)) {
        dimensions.push("FEATURES");
    }

    if (
        /\b(user limits?|seat limits?|number of users|team size|contact limits?|record limits?|usage limits?)\b/i.test(
            query
        )
    ) {
        dimensions.push("USER_LIMITS");
    }

    if (
        /\b(restrictions?|limitations?|constraints?|add-ons?|feature availability)\b/i.test(
            query
        )
    ) {
        dimensions.push("RESTRICTIONS");
    }

    return dimensions;
}

function getVendorResearchIntent(
    dimensions: VendorResearchDimension[]
): "PRICING" | "FEATURES" | "GENERAL" {
    if (dimensions.includes("PRICING")) {
        return "PRICING";
    }

    if (dimensions.includes("FEATURES")) {
        return "FEATURES";
    }

    return "GENERAL";
}

function getWebResultDeduplicationKey(
    result: WebSearchResult
): string {
    return `${result.url}::${result.researchDimension ?? "GENERAL"}`;
}


/**
 * Resolve a direct vendor only when a non-generic entity from the query
 * is also present in the initial search evidence. This is candidate
 * resolution, not proof of vendor ownership.
 */
function resolveDirectVendor(
    entities: string[],
    results: WebSearchResult[]
): { name: string; reason: string } | null {
    const evidence = results
        .map((result) => `${result.title} ${result.content} ${result.url}`)
        .join(" ")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ");

    for (const entity of entities) {
        const normalized = entity
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim();

        if (!normalized || NON_VENDOR_ENTITY_NAMES.has(normalized)) {
            continue;
        }

        if (NON_VENDOR_ENTITY_NAMES.has(normalized.split(" ")[0])) {
            continue;
        }

        if (evidence.includes(normalized)) {
            return {
                name: entity,
                reason: "Named in the user query and supported by initial search evidence.",
            };
        }
    }

    return null;
}

export async function retrieveContext(
    input: RetrieveContextInput,
    dependencies: {
        webSearchProvider?: WebSearchProvider;
        historicalEntityExtractor?: (
            messages: RetrievedMessage[]
        ) => ReturnType<typeof extractHistoricalEntities>;
        historicalCandidateRetriever?: typeof getHistoricalConversationCandidates;
        historicalCandidateSelector?: typeof selectRelevantHistoricalCandidates;
        productDiscoverer?: typeof discoverProducts;
        productResearcher?: typeof researchDiscoveredProducts;
        vendorResearcher?: typeof researchVendors;
    } = {}
): Promise<RetrieveContextResult> {

    if (!input.userId.trim()) {
        throw new Error("A user ID is required for retrieval.");
    }

    const searchProvider =
        dependencies.webSearchProvider ?? webSearch;

    const productDiscoverer =
        dependencies.productDiscoverer ?? discoverProducts;

    const productResearcher =
        dependencies.productResearcher ?? researchDiscoveredProducts;

    const vendorResearcher =
        dependencies.vendorResearcher ?? researchVendors;

    const understanding = understandQuery(input.query, {
        referenceDate: input.referenceDate,
        timeZone: input.timeZone,
    });

    const researchBrief = buildResearchBrief(input.query);

    const plannedWebQuery = planWebSearchQuery(understanding);

    const shouldRunProductDiscovery =
        isProductDiscoveryQuery(input.query) &&
        understanding.requiredSources.web;

    const webQuery = shouldRunProductDiscovery
        ? input.query
        : plannedWebQuery;

    const {
        searchTerms,
        temporalConstraint,
    } = understanding;

    const shouldSearchMemories =
        understanding.requiredSources.memories;

    const shouldSearchConversations =
        understanding.requiredSources.conversations;

    const memoryQuery = buildMemoryQuery(
        understanding.entities,
        searchTerms
    );

    const memoryPromise =
        shouldSearchMemories && memoryQuery
            ? searchMemories({
                userId: input.userId,
                query: memoryQuery,
                limit: MEMORY_LIMIT,
            })
            : Promise.resolve({
                memories: [],
                query: "",
                total: 0,
            });

    let startDate: Date | undefined;
    let endDate: Date | undefined;

    if (temporalConstraint?.startDate) {
        startDate = calendarDateToUtc(
            temporalConstraint.startDate,
            input.timeZone
        );
    }

    if (temporalConstraint?.endDate) {
        endDate = calendarDateToUtc(
            temporalConstraint.endDate,
            input.timeZone
        );
    }

    const conversationTerms = searchTerms.slice(
        0,
        MAX_CONVERSATION_SEARCH_TERMS
    );

    const conversationPromise = shouldSearchConversations
        ? Promise.all(
            conversationTerms.map((term) =>
                searchConversations({
                    userId: input.userId,
                    query: term,
                    startDate,
                    endDate,
                    limit: CONVERSATION_LIMIT,
                })
            )
        )
        : Promise.resolve([]);

    // General web research, including PostgreSQL release discovery.

    const webPromise = webQuery
        ? (async () => {
            // Product discovery: discover vendors, then research each vendor.
            if (shouldRunProductDiscovery) {
                try {
                    const discovery = await productDiscoverer({
                        query: input.query,
                        searchProvider,
                    });

                    if (discovery.failed) {
                        return {
                            result: {
                                query: input.query,
                                results: discovery.results,
                                responseTime: discovery.responseTime,
                            },
                            status: "FAILED" as const,
                            error: "Product discovery search failed.",
                        };
                    }

                    if (discovery.vendors.length === 0) {
                        return {
                            result: {
                                query: input.query,
                                results: discovery.results,
                                responseTime: discovery.responseTime,
                            },
                            status: "PARTIAL" as const,
                            error: "No evidence-supported vendors were discovered.",
                        };
                    }

                    const discoveryResearchDimensions =
                        getProductResearchDimensions(input.query);

                    const vendorResearch = dependencies.productResearcher
                        ? await productResearcher(
                            discovery.vendors,
                            searchProvider
                        )
                        : await vendorResearcher({
                            vendors: discovery.vendors,
                            intent: getVendorResearchIntent(discoveryResearchDimensions),
                            dimensions: discoveryResearchDimensions,
                            researchBrief,
                            searchProvider,
                        });

                    const uniqueResults = new Map<
                        string,
                        WebSearchResult
                    >();

                    for (const result of discovery.results) {
                        const discoveryResult: WebSearchResult = {
                            ...result,
                            vendorName: null,
                            sourceKind: "DISCOVERY",
                        };

                        uniqueResults.set(
                            getWebResultDeduplicationKey(discoveryResult),
                            discoveryResult
                        );
                    }

                    let additionalResponseTime = 0;
                    let hasAdditionalResponseTime = false;
                    let failedSearchCount = 0;
                    let vendorsWithoutResults = 0;


                    for (const research of vendorResearch) {
                        failedSearchCount += research.failedQueries.length;

                        if (research.results.length === 0) {
                            vendorsWithoutResults++;
                        }

                        if (research.responseTime !== null) {
                            additionalResponseTime += research.responseTime;
                            hasAdditionalResponseTime = true;
                        }

                        for (const result of research.results) {
                            const key = getWebResultDeduplicationKey(result);

                            if (!uniqueResults.has(key)) {
                                uniqueResults.set(key, result);
                            }
                        }
                    }

                    const responseTime =
                        discovery.responseTime !== null &&
                            hasAdditionalResponseTime
                            ? discovery.responseTime + additionalResponseTime
                            : discovery.responseTime ??
                            (hasAdditionalResponseTime
                                ? additionalResponseTime
                                : null);

                    const isPartial =
                        failedSearchCount > 0 ||
                        vendorsWithoutResults > 0;

                    return {
                        result: {
                            query: input.query,
                            results: [...uniqueResults.values()],
                            responseTime,
                        },
                        status: isPartial
                            ? "PARTIAL" as const
                            : "SUCCESS" as const,
                        error: isPartial
                            ? `${failedSearchCount} searches failed and ${vendorsWithoutResults} vendors returned no research results.`
                            : null,
                    };
                } catch (error) {
                    console.error(
                        "Muninn product discovery failed:",
                        error
                    );

                    return {
                        result: {
                            query: input.query,
                            results: [],
                            responseTime: null,
                        },
                        status: "FAILED" as const,
                        error: error instanceof Error
                            ? error.message
                            : "Product discovery failed.",
                    };
                }
            }

            // Existing general research and PostgreSQL release discovery.
            let firstResult;

            try {
                firstResult = await searchProvider.search({
                    query: webQuery,
                    maxResults: 5,
                });
            } catch (error) {
                return {
                    result: {
                        query: webQuery,
                        results: [],
                        responseTime: null,
                    },
                    status: "FAILED" as const,
                    error:
                        error instanceof Error
                            ? error.message
                            : "Unknown web search error",
                };
            }

            // Direct vendor research reuses the shared vendor research pipeline.
            const vendorResearchDimensions =
                getProductResearchDimensions(input.query);

            if (vendorResearchDimensions.length > 0) {
                const vendor = resolveDirectVendor(
                    understanding.entities,
                    firstResult.results
                );

                if (vendor) {
                    try {
                        const vendorResearch = await vendorResearcher({
                            vendors: [vendor],
                            intent: getVendorResearchIntent(vendorResearchDimensions),
                            dimensions: vendorResearchDimensions,
                            researchBrief,
                            searchProvider,
                        });

                        const uniqueResults = new Map<string, WebSearchResult>();

                        for (const result of firstResult.results) {
                            uniqueResults.set(
                                getWebResultDeduplicationKey(result),
                                result
                            );
                        }

                        let failedSearchCount = 0;
                        let vendorResultCount = 0;
                        let additionalResponseTime = 0;
                        let hasAdditionalResponseTime = false;

                        for (const research of vendorResearch) {
                            failedSearchCount += research.failedQueries.length;
                            vendorResultCount += research.results.length;

                            if (research.responseTime !== null) {
                                additionalResponseTime += research.responseTime;
                                hasAdditionalResponseTime = true;
                            }

                            for (const result of research.results) {
                                const key = getWebResultDeduplicationKey(result);

                                if (!uniqueResults.has(key)) {
                                    uniqueResults.set(key, result);
                                }
                            }
                        }

                        const isPartial =
                            failedSearchCount > 0 || vendorResultCount === 0;

                        return {
                            result: {
                                query: `${firstResult.query} | ${vendor.name} ${vendorResearchDimensions.join(", ").toLowerCase()} research`,
                                results: [...uniqueResults.values()],
                                responseTime:
                                    firstResult.responseTime !== null &&
                                        hasAdditionalResponseTime
                                        ? firstResult.responseTime + additionalResponseTime
                                        : firstResult.responseTime ??
                                        (hasAdditionalResponseTime
                                            ? additionalResponseTime
                                            : null),
                            },
                            status: isPartial ? "PARTIAL" as const : "SUCCESS" as const,
                            error: isPartial
                                ? `${failedSearchCount} vendor research searches failed or returned no results.`
                                : null,
                        };
                    } catch (error) {
                        console.error("Muninn direct vendor research failed:", error);

                        return {
                            result: firstResult,
                            status: "PARTIAL" as const,
                            error: error instanceof Error
                                ? error.message
                                : "Direct vendor research failed.",
                        };
                    }
                }
            }

            const asksForLatestVersion =
                /\b(latest|newest|current)\b/i.test(input.query) &&
                /\b(version|release|major)\b/i.test(input.query);

            if (!asksForLatestVersion) {
                return {
                    result: firstResult,
                    status: "SUCCESS" as const,
                    error: null,
                };
            }

            const discoveredRelease = discoverPostgresRelease(
                firstResult.results
            );

            if (!discoveredRelease) {
                return {
                    result: firstResult,
                    status: "SUCCESS" as const,
                    error: null,
                };
            }

            const detailsQuery = planReleaseDetailsQuery(
                discoveredRelease.subject,
                discoveredRelease.version
            );

            if (!detailsQuery) {
                return {
                    result: firstResult,
                    status: "SUCCESS" as const,
                    error: null,
                };
            }

            try {
                const secondResult = await searchProvider.search({
                    query: detailsQuery,
                    maxResults: 5,
                });

                const uniqueResults = new Map(
                    firstResult.results.map((item) => [
                        item.url,
                        item,
                    ])
                );

                for (const item of secondResult.results) {
                    if (!uniqueResults.has(item.url)) {
                        uniqueResults.set(item.url, item);
                    }
                }

                return {
                    result: {
                        query: `${firstResult.query} | ${secondResult.query}`,
                        results: [...uniqueResults.values()],
                        responseTime:
                            firstResult.responseTime !== null &&
                                secondResult.responseTime !== null
                                ? firstResult.responseTime +
                                secondResult.responseTime
                                : null,
                    },
                    status: "SUCCESS" as const,
                    error: null,
                };
            } catch (error) {
                return {
                    result: firstResult,
                    status: "PARTIAL" as const,
                    error:
                        error instanceof Error
                            ? error.message
                            : "Release details search failed.",
                };
            }
        })()
        : Promise.resolve({
            result: {
                query: input.query,
                results: [],
                responseTime: null,
            },
            status: "NOT_REQUESTED" as const,
            error: null,
        });


    // First retrieve memories, conversations, and general web evidence.
    const [
        memoryResult,
        conversationResults,
        webResult,
    ] = await Promise.all([
        memoryPromise,
        conversationPromise,
        webPromise,
    ]);

    const uniqueMatches = new Map<
        string,
        (typeof conversationResults)[number]["messages"][number]
    >();

    for (const result of conversationResults) {
        for (const message of result.messages) {
            if (message.id === input.currentMessageId) continue;

            uniqueMatches.set(message.id, message);
        }
    }

    let matchedMessages = [...uniqueMatches.values()]
        .sort(
            (a, b) =>
                b.createdAt.getTime() - a.createdAt.getTime()
        )
        .slice(0, CONVERSATION_LIMIT);

    // Fall back to bounded LLM-based candidate retrieval when
    // keyword search returns no matches or only weak matches.
    if (
        understanding.intent === "HISTORICAL_RECALL" &&
        shouldSearchConversations &&
        !hasStrongHistoricalMatch(matchedMessages, searchTerms)
    ) {
        try {
            const candidateRetriever =
                dependencies.historicalCandidateRetriever ??
                getHistoricalConversationCandidates;

            const candidateSelector =
                dependencies.historicalCandidateSelector ??
                selectRelevantHistoricalCandidates;

            const candidates = await candidateRetriever({
                userId: input.userId,
                excludeMessageId: input.currentMessageId,
            });

            const selection = await candidateSelector(
                input.query,
                candidates
            );

            const selectedMessages =
                selection.candidates.flatMap(
                    (candidate) => candidate.messages
                );

            // Preserve keyword matches and merge candidate-selected messages.
            const mergedMessages = new Map(
                matchedMessages.map((message) => [
                    message.id,
                    message,
                ])
            );

            for (const message of selectedMessages) {
                if (message.id === input.currentMessageId) {
                    continue;
                }

                mergedMessages.set(message.id, message);
            }

            matchedMessages = [...mergedMessages.values()]
                .sort(
                    (a, b) =>
                        b.createdAt.getTime() -
                        a.createdAt.getTime()
                )
                .slice(0, CONVERSATION_LIMIT);

            console.info("Historical candidate retrieval:", {
                candidateCount: candidates.length,
                selectedCount: selection.candidates.length,
                keywordMatchCount: uniqueMatches.size,
                selectedMessageCount: selectedMessages.length,
                finalMessageCount: matchedMessages.length,
                rejectedCount: selection.rejectedIds.length,
                model: selection.model,
            });
        } catch (error) {
            console.error(
                "Historical candidate retrieval failed:",
                error
            );
        }
    }

    // Expand the matching messages before extracting historical entities.
    const expandedContext =
        matchedMessages.length > 0
            ? await expandConversationContext({
                userId: input.userId,
                messageIds: matchedMessages
                    .slice(0, CONTEXT_MATCH_LIMIT)
                    .map((message) => message.id),
            })
            : {
                matchedMessageIds: [],
                messages: [],
            };

    // Retrieve previously persisted research observations for the
    // historical messages selected above. This does not trigger web search.
    const historicalObservations =
        expandedContext.messages.length > 0
            ? await retrieveHistoricalResearch({
                userId: input.userId,
                messageIds: expandedContext.messages.map(
                    (message) => message.id
                ),
            })
            : [];

    // Historical research runs only when both conversation history
    // and current web research are required.
    let historicalEntities: Awaited<
        ReturnType<typeof extractHistoricalEntities>
    >["entities"] = [];

    let historicalResearchFailed = false;
    let historicalResearchResponseTime = 0;
    let historicalResearchResults: HistoricalResearchResult[] = [];
    let historicalSearchResults: WebSearchResult[] = [];

    if (
        shouldSearchConversations &&
        understanding.requiredSources.web &&
        expandedContext.messages.length > 0
    ) {
        try {
            const extractor =
                dependencies.historicalEntityExtractor ??
                extractHistoricalEntities;

            const extraction = await extractor(
                expandedContext.messages
            );

            historicalEntities = extraction.entities;

            const historicalQueries =
                planHistoricalResearchQueries(
                    historicalEntities,
                    input.query
                );

            const historicalResearch =
                await executeHistoricalResearch(
                    historicalQueries,
                    searchProvider
                );

            historicalResearchResults = historicalResearch.results;

            historicalSearchResults =
                historicalResearchResults.flatMap(
                    (item) => item.results
                );

            historicalResearchResponseTime =
                historicalResearch.responseTime;

            historicalResearchFailed =
                historicalResearch.failedCount > 0;
        } catch (error) {
            historicalResearchFailed = true;

            console.error(
                "Historical research failed:",
                error
            );
        }
    }

    // Merge general and entity-specific research before ranking.
    const combinedWebResults = [
        ...webResult.result.results,
        ...historicalSearchResults,
    ];

    const trustedDomains = (
        process.env.MUNINN_TRUSTED_DOMAINS ?? ""
    )
        .split(",")
        .map((domain) => domain.trim())
        .filter(Boolean);

    const rankedWebResults = rankWebResults({
        results: combinedWebResults,
        referenceDate: input.referenceDate,
        trustedDomains,
    });

    const webSearchStatus =
        historicalResearchFailed &&
            webResult.status !== "FAILED"
            ? "PARTIAL" as const
            : webResult.status;

    const webResponseTime =
        webResult.result.responseTime !== null
            ? webResult.result.responseTime +
            historicalResearchResponseTime
            : historicalResearchResponseTime || null;

    return {
        evidence: {
            understanding,
            memories: memoryResult.memories,
            matchedMessages,
            conversationContext: expandedContext.messages,
            webResults: rankedWebResults,
            historicalEntities,
            historicalResearch: historicalResearchResults,
            historicalObservations,
            webSearchStatus,
        },
        metadata: {
            memoryCount: memoryResult.memories.length,
            matchedMessageCount: matchedMessages.length,
            historicalEntityCount: historicalEntities.length,
            contextMessageCount: expandedContext.messages.length,
            webResultCount: combinedWebResults.length,
            webResponseTime,
        },
    };
}
