
import type { RetrievedEvidence } from "@/lib/retrieval/types";

export interface EvidenceReference {
    id: string;
    type: "memory" | "conversation" | "web";
    title: string;
    url?: string;
    content: string;
}

export interface FormattedEvidence {
    content: string;
    references: EvidenceReference[];
}

const MAX_MEMORY_ITEMS = 10;
const MAX_CONVERSATION_MESSAGES = 20;
const MAX_WEB_RESULTS = 5;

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

    const conversations = evidence.conversationContext
        .slice(0, MAX_CONVERSATION_MESSAGES)
        .map((message, index) => {
            const id = `C${index + 1}`;

            references.push({
                id,
                type: "conversation",
                title: `${message.role} message`,
                content: truncate(message.content),
            });

            return {
                id,
                role: message.role,
                content: truncate(message.content),
                createdAt: message.createdAt.toISOString(),
            };
        });

    const webResults = evidence.webResults
        .slice(0, MAX_WEB_RESULTS)
        .map((result, index) => {
            const id = `W${index + 1}`;

            references.push({
                id,
                type: "web",
                title: result.title,
                url: result.url,
                content: truncate(result.content),
            });

            return {
                id,
                title: truncate(result.title, 300),
                url: result.url,
                content: truncate(result.content),
                score: result.score,
                publishedDate: result.publishedDate,
            };
        });

    const payload = {
        searchStatus: evidence.webSearchStatus,
        memories,
        conversations,
        webResults,
    };

    return {
        content: JSON.stringify(payload, null, 2),
        references,
    };
}
