import { webSearch } from "@/lib/search";
import { searchMemories } from "@/lib/memory/retrieval/search";
import { understandQuery } from "@/lib/memory/retrieval/query-understanding/understand";
import { searchConversations } from "@/lib/conversations/retrieval/search";
import { expandConversationContext } from "@/lib/conversations/retrieval/context";
import type { WebSearchProvider } from "@/lib/search/types";
import { rankWebResults } from "@/lib/search/ranking";
import type {
    RetrieveContextInput,
    RetrieveContextResult,
} from "./types";
import {
    planWebSearchQuery,
    planReleaseDetailsQuery,
} from "@/lib/search/query-planner";

import { discoverPostgresRelease } from "@/lib/search/release-discovery";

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

    // Resolve local midnight into its corresponding UTC instant.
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
export async function retrieveContext(
    input: RetrieveContextInput,
    dependencies: {
        webSearchProvider?: WebSearchProvider;
    } = {}
): Promise<RetrieveContextResult> {
    if (!input.userId.trim()) {
        throw new Error("A user ID is required for retrieval.");
    }

    const searchProvider =
        dependencies.webSearchProvider ?? webSearch;

    const understanding = understandQuery(input.query, {
        referenceDate: input.referenceDate,
        timeZone: input.timeZone,
    });

    const plannedWebQuery = planWebSearchQuery(understanding);

    const {
        intent,
        searchTerms,
        temporalConstraint,
    } = understanding;

    const shouldSearchMemories =
        understanding.requiredSources.memories;

    const shouldSearchConversations =
        understanding.requiredSources.conversations;

    const memoryQuery = (
        understanding.entities.length > 0
            ? understanding.entities
            : searchTerms.slice(0, 3)
    ).join(" ");

    const memoryPromise =
        shouldSearchMemories && memoryQuery
            ? searchMemories({
                userId: input.userId,
                query: memoryQuery,
                limit: MEMORY_LIMIT,
            })
            : Promise.resolve({ memories: [], query: "", total: 0 });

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

    // Conversation search uses substring matching, so search terms
    // independently rather than requiring one exact multi-word phrase.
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


    const webPromise = plannedWebQuery
        ? (async () => {
            let firstResult;

            // Stage 1: discover the latest release.
            try {
                firstResult = await searchProvider.search({
                    query: plannedWebQuery,
                    maxResults: 5,
                });
            } catch (error) {
                return {
                    result: {
                        query: plannedWebQuery,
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

            // Discover a final release from official evidence.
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

            // Stage 2: retrieve version-specific release details.
            try {
                const secondResult = await searchProvider.search({
                    query: detailsQuery,
                    maxResults: 5,
                });

                // Merge results while removing duplicate URLs.
                const uniqueResults = new Map(
                    firstResult.results.map((item) => [item.url, item])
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
            } catch (error: unknown) {
                // Stage 1 succeeded, but targeted research failed.
                // Preserve the first-stage evidence and report partial success.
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


    const [memoryResult, conversationResults, webResult] =
        await Promise.all([
            memoryPromise,
            conversationPromise,
            webPromise,
        ]);

    const trustedDomains = (
        process.env.MUNINN_TRUSTED_DOMAINS ?? ""
    )
        .split(",")
        .map((domain) => domain.trim())
        .filter(Boolean);

    const rankedWebResults = rankWebResults({
        results: webResult.result.results,
        referenceDate: input.referenceDate,
        trustedDomains,
    });

    const uniqueMatches = new Map<
        string,
        (typeof conversationResults)[number]["messages"][number]
    >();

    for (const result of conversationResults) {
        for (const message of result.messages) {
            uniqueMatches.set(message.id, message);
        }
    }

    const matchedMessages = [...uniqueMatches.values()]
        .sort(
            (a, b) =>
                b.createdAt.getTime() - a.createdAt.getTime()
        )
        .slice(0, CONVERSATION_LIMIT);

    const expandedContext =
        matchedMessages.length > 0
            ? await expandConversationContext({
                userId: input.userId,
                messageIds: matchedMessages
                    .slice(0, CONTEXT_MATCH_LIMIT)
                    .map((message) => message.id),
            })
            : { matchedMessageIds: [], messages: [] };

    return {
        evidence: {
            understanding,
            memories: memoryResult.memories,
            matchedMessages,
            conversationContext: expandedContext.messages,
            webResults: rankedWebResults,
            webSearchStatus: webResult.status,
        },
        metadata: {
            memoryCount: memoryResult.memories.length,
            matchedMessageCount: matchedMessages.length,
            contextMessageCount: expandedContext.messages.length,
            webResultCount: webResult.result.results.length,
            webResponseTime: webResult.result.responseTime,
        },
    };
}
