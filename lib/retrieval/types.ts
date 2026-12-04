import type { QueryUnderstanding } from "@/lib/memory/retrieval/query-understanding/types";
import type { RetrievedMemory } from "@/lib/memory/retrieval/types";
import type { RetrievedMessage } from "@/lib/conversations/retrieval/types";
import type { WebSearchResult } from "@/lib/search/types";
import type { ValidatedHistoricalEntity } from "@/lib/conversations/retrieval/historical-entities/validators";
import type { HistoricalResearchResult } from "@/lib/conversations/retrieval/historical-entities/search";
import type { RetrievedHistoricalResearch } from "@/lib/research-observations/retrieval";

export type WebSearchStatus =
  | "NOT_REQUESTED"
  | "SUCCESS"
  | "PARTIAL"
  | "FAILED";

export interface RetrieveContextInput {
  userId: string;
  query: string;
  referenceDate: Date;
  timeZone: string;
  currentMessageId: string;
}

export interface RetrievedEvidence {
  understanding: QueryUnderstanding;
  memories: RetrievedMemory[];
  matchedMessages: RetrievedMessage[];
  conversationContext: RetrievedMessage[];
  webResults: WebSearchResult[];
  webSearchStatus: WebSearchStatus;
  historicalEntities: ValidatedHistoricalEntity[];
  historicalResearch: HistoricalResearchResult[];
  historicalObservations: RetrievedHistoricalResearch[];
}

export interface RetrieveContextResult {
  evidence: RetrievedEvidence;
  metadata: {
    memoryCount: number;
    historicalEntityCount: number;
    matchedMessageCount: number;
    contextMessageCount: number;
    webResultCount: number;
    webResponseTime: number | null;
  };
}