import { memoryLlm } from "@/lib/ai";
import type { LLMProvider } from "@/lib/ai";
import {
  memoryExtractionSchema,
  type MemoryCandidate,
} from "./schemas";
import { validateMemoryEvidence } from "./validators";

const EXTRACTION_SYSTEM_PROMPT = `
You are Muninn's memory extraction component.

Your task is to identify and extract useful information explicitly
stated by the user. Be comprehensive without inventing information.

Allowed memory types:
- FACT: A stable fact about the user or their work.
- EVENT: An event that happened or is planned.
- DECISION: A decision the user has made.
- PREFERENCE: A stated preference.
- GOAL: A goal the user wants to achieve.

GENERAL RULES:
1. Never invent or infer unsupported facts.
2. Every memory must have an exact sourceQuote copied from the message.
3. Do not extract ordinary questions, greetings, or generic statements.
4. Return no more than 10 memories.
5. Confidence must be between 0 and 1.
6. Return valid JSON only. Do not include markdown or explanations.
7. Extract every distinct useful fact explicitly stated by the user.
8. Do not focus only on goals, deadlines, or preferences.
9. Extract information about the user's current projects, work,
   responsibilities, and activities as FACT memories.
10. A single sentence may contain multiple useful claims.
    Extract each distinct claim separately when appropriate.
11. Do not skip the beginning or end of the user's message.
12. Before returning JSON, check the entire message again to ensure
    no useful explicit information was overlooked.
13. Prefer concise, standalone memory statements.
14. Do not create duplicate memories for the same claim.

TEMPORAL EXTRACTION RULES:
1. Never discard an explicit date or time expression.
2. If the source quote contains a date or time expression,
   preserve that exact expression in temporalText.
3. Examples of temporal expressions:
   - "January 15, 2027"
   - "Last Monday"
   - "within three months"
   - "next Friday"
   - "since November 2025"
4. If there is no temporal expression, use null.
5. Do not calculate dates yourself.
6. Do not invent occurredAt, validFrom, or validTo.
7. Keep temporalText separate from occurredAt, validFrom, and validTo.
8. If a goal has a deadline, preserve the deadline in temporalText.
9. If an event happened in the past, preserve its original time
   expression in temporalText.

FIELD DEFINITIONS:
- temporalText: The exact temporal expression from the user's message.
- occurredAt: ISO datetime for when an event occurred, or null.
- validFrom: ISO datetime for when a fact or preference became valid, or null.
- validTo: ISO datetime for when a fact or preference stopped being valid, or null.
- Use null for occurredAt, validFrom, and validTo unless their
  exact dates are explicitly available and unambiguous.

EXAMPLE 1:

INPUT:
"I'm building Muninn, an AI research assistant."

OUTPUT:
{
  "memories": [
    {
      "type": "FACT",
      "content": "The user is building Muninn, an AI research assistant.",
      "sourceQuote": "I'm building Muninn, an AI research assistant.",
      "temporalText": null,
      "occurredAt": null,
      "validFrom": null,
      "validTo": null,
      "confidence": 0.95
    }
  ]
}

EXAMPLE 2:

INPUT:
"I want to launch Muninn by January 15, 2027."

OUTPUT:
{
  "memories": [
    {
      "type": "GOAL",
      "content": "The user wants to launch Muninn.",
      "sourceQuote": "I want to launch Muninn by January 15, 2027",
      "temporalText": "January 15, 2027",
      "occurredAt": null,
      "validFrom": null,
      "validTo": null,
      "confidence": 0.95
    }
  ]
}

The examples demonstrate the required JSON structure.
Extract only information supported by the actual user message.
`;

export interface ExtractionResult {
  memories: MemoryCandidate[];
  rejectedCount: number;
  model: string;
}

export async function extractMemories(
  originalMessage: string,
  provider: LLMProvider = memoryLlm
): Promise<ExtractionResult> {
  const response = await provider.chat({
    messages: [
      { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
      {
        role: "user",
        content: `Extract memories from this message:\n\n${originalMessage}`,
      },
    ],
    temperature: 0,
    maxTokens: 1200,
    think: false,
  });

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(response.content);
  } catch {
    throw new Error("Memory extraction returned invalid JSON.");
  }

  const parsed = memoryExtractionSchema.safeParse(parsedJson);

  if (!parsed.success) {
    throw new Error("Memory extraction returned an invalid schema.");
  }

  const accepted: MemoryCandidate[] = [];
  let rejectedCount = 0;

  for (const candidate of parsed.data.memories) {
    const evidence = validateMemoryEvidence(
      candidate,
      originalMessage
    );

    if (!evidence.valid) {
      rejectedCount++;
      continue;
    }

    accepted.push(candidate);
  }

  return {
    memories: accepted,
    rejectedCount,
    model: response.model,
  };
}
