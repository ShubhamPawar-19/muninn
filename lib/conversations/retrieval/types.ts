import type { MessageRole } from "@prisma/client";

export interface ConversationSearchInput {
  userId: string;
  query: string;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
}

export interface RetrievedMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: Date;
  conversationId: string;
}

export interface ConversationSearchResult {
  messages: RetrievedMessage[];
  query: string;
  total: number;
}