
import { searchMemories } from "@/lib/memory/retrieval/search";
import { understandQuery } from "@/lib/memory/retrieval/query-understanding/understand";
import { searchConversations } from "@/lib/conversations/retrieval/search";
import { expandConversationContext } from "@/lib/conversations/retrieval/context";

import type {
    RetrieveContextInput,
    RetrieveContextResult,
} from "./types";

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
    input: RetrieveContextInput
): Promise<RetrieveContextResult> {
    if (!input.userId.trim()) {
        throw new Error("A user ID is required for retrieval.");
    }

    const understanding = understandQuery(input.query, {
        referenceDate: input.referenceDate,
        timeZone: input.timeZone,
    });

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

    const [memoryResult, conversationResults] = await Promise.all([
        memoryPromise,
        conversationPromise,
    ]);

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
        },
        metadata: {
            memoryCount: memoryResult.memories.length,
            matchedMessageCount: matchedMessages.length,
            contextMessageCount: expandedContext.messages.length,
        },
    };
}
