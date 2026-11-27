import type { QueryUnderstanding } from "@/lib/memory/retrieval/query-understanding/types";
import type { RetrievedMemory } from "@/lib/memory/retrieval/types";
import type { RetrievedMessage } from "@/lib/conversations/retrieval/types";

export interface RetrieveContextInput {
  userId: string;
  query: string;
  referenceDate: Date;
  timeZone: string;
}

export interface RetrievedEvidence {
  understanding: QueryUnderstanding;
  memories: RetrievedMemory[];
  matchedMessages: RetrievedMessage[];
  conversationContext: RetrievedMessage[];
}

export interface RetrieveContextResult {
  evidence: RetrievedEvidence;
  metadata: {
    memoryCount: number;
    matchedMessageCount: number;
    contextMessageCount: number;
  };
}