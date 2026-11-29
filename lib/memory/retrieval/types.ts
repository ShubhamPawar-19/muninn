import type { MemoryType } from "@prisma/client";

export interface MemorySearchInput {
  userId: string;
  query: string;
  limit?: number;
}

export interface RetrievedMemory {
  id: string;
  type: MemoryType;
  content: string;
  sourceQuote: string | null;
  temporalText: string | null;
  occurredAt: Date | null;
  validFrom: Date | null;
  validTo: Date | null;
  confidence: number | null;
  sourceMessageId: string;
  sourceMessage: {
    id: string;
    role: "USER" | "ASSISTANT";
    content: string;
    createdAt: Date;
  };
  createdAt: Date;
  score: number;
}

export interface MemorySearchResult {
  memories: RetrievedMemory[];
  query: string;
  total: number;
}