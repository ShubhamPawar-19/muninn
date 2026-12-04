
import { z } from "zod";

import { llm } from "@/lib/ai";
import type { LLMProvider } from "@/lib/ai";

import type {
  HistoricalConversationCandidate,
} from "./candidates";

const candidateSelectionSchema = z.object({
  conversationIds: z.array(z.string().min(1)).max(10),
});

export interface CandidateSelectionResult {
  candidates: HistoricalConversationCandidate[];
  rejectedIds: string[];
  model: string;
}

const SELECTION_SYSTEM_PROMPT = `
You are Muninn's historical conversation retrieval component.

Your task is to identify which supplied conversations may contain
evidence relevant to answering the user's current question.

You receive:
- The user's current question.
- A bounded list of historical conversations.
- Each conversation's ID, title, and messages.

RULES:

1. Select only conversation IDs supplied in the input.
2. Never invent or modify conversation IDs.
3. Select conversations that contain information useful for answering
   the current question.
4. Consider both USER and ASSISTANT messages.
5. An ASSISTANT message can establish what the assistant previously
   recommended or explained.
6. A USER message can establish what the user requested, stated,
   preferred, chose, or confirmed.
7. Never interpret an assistant recommendation as a user decision.
8. Do not select conversations merely because they discuss a
   broadly similar topic.
9. If no conversation is relevant, return an empty array.
10. Return no more than 10 conversation IDs.

You are selecting retrieval candidates, not answering the question.
Do not extract facts or generate an answer.

Return valid JSON only.

Required structure:
{
  "conversationIds": ["conversation-id-1"]
}
`;

export async function selectRelevantHistoricalCandidates(
  query: string,
  candidates: HistoricalConversationCandidate[],
  provider: LLMProvider = llm
): Promise<CandidateSelectionResult> {
  if (!query.trim()) {
    throw new Error("A query is required for candidate selection.");
  }

  if (candidates.length === 0) {
    return {
      candidates: [],
      rejectedIds: [],
      model: "not_requested",
    };
  }

  const boundedCandidates = candidates.slice(0, 10);

  const response = await provider.chat({
    messages: [
      {
        role: "system",
        content: SELECTION_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: JSON.stringify({
          query,
          candidates: boundedCandidates.map((candidate) => ({
            conversationId: candidate.conversationId,
            title: candidate.title,
            updatedAt: candidate.updatedAt.toISOString(),
            messages: candidate.messages.map((message) => ({
              id: message.id,
              role: message.role,
              content: message.content,
              createdAt: message.createdAt.toISOString(),
            })),
          })),
        }),
      },
    ],
    temperature: 0,
    maxTokens: 500,
    think: false,
  });

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(response.content);
  } catch {
    throw new Error(
      "Historical candidate selection returned invalid JSON."
    );
  }

  const parsed = candidateSelectionSchema.safeParse(parsedJson);

  if (!parsed.success) {
    throw new Error(
      "Historical candidate selection returned an invalid schema."
    );
  }

  const candidateMap = new Map(
    boundedCandidates.map((candidate) => [
      candidate.conversationId,
      candidate,
    ])
  );

  const selectedIds = [...new Set(parsed.data.conversationIds)];

  const selectedCandidates: HistoricalConversationCandidate[] = [];
  const rejectedIds: string[] = [];

  for (const id of selectedIds) {
    const candidate = candidateMap.get(id);

    if (!candidate) {
      rejectedIds.push(id);
      continue;
    }

    selectedCandidates.push(candidate);
  }

  return {
    candidates: selectedCandidates,
    rejectedIds,
    model: response.model,
  };
}
