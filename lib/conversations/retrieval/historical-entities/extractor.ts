
import { llm } from "@/lib/ai";
import type { LLMProvider } from "@/lib/ai";
import type { RetrievedMessage } from "../types";
import { historicalEntityExtractionSchema } from "./schema";
import {
    validateHistoricalEntities,
    type ValidatedHistoricalEntity,
} from "./validators";

const EXTRACTION_SYSTEM_PROMPT = `
You are Muninn's historical research extraction component.

Your task is to identify named entities and their historical
observations explicitly discussed in the supplied conversation messages.

Focus on:
- Software products and tools
- Companies and organizations
- Services and platforms
- Technologies and frameworks

Extract historical observations such as:
- Prices and pricing plans
- Features and capabilities
- Ratings
- Other relevant factual claims

ENTITY RULES:
1. Extract only entities explicitly mentioned in the messages.
2. Never invent, infer, or expand entity names.
3. Every entity must reference the exact source message ID.
4. Every entity must include an exact sourceQuote copied
   from that source message's content.
5. The entity sourceQuote must contain the entity name.
6. Preserve the entity's original name as written.
7. Both USER and ASSISTANT messages can establish that
   an entity was discussed.
8. Do not treat an assistant suggestion as a user-confirmed
   decision or shortlist.
9. Extract distinct entities only.
10. Return no more than 20 entities.

OBSERVATION RULES:
1. Extract only observations explicitly supported by the source message.
2. Every observation must have its own exact sourceQuote.
3. The observation sourceQuote must be copied verbatim
   from the same message as its entity.
4. Never invent historical prices, plans, currencies,
   billing intervals, or seat counts.
5. Preserve price values and units exactly as written.
6. Use null for unavailable pricing metadata.
7. Do not calculate or convert prices.
8. Do not treat an observation from an assistant message
   as a user-confirmed fact or decision.
9. Use PRICE for pricing information.
10. Use FEATURE for product capabilities.
11. Use RATING for ratings or review scores.
12. Use OTHER for other relevant observations.
13. An entity can have an empty observations array.
14. Every observation sourceQuote must explicitly contain the
    exact entity name it belongs to.
15. Never attach a price, feature, or rating to an entity when
    the supporting quote refers to another entity.
16. For PRICE observations, value must be copied verbatim
    from observation sourceQuote.
17. If the message does not provide an unambiguous quote
    connecting an observation to an entity, omit that observation.
FIELD DEFINITIONS:
- name: Exact entity name as written in the message.
- sourceMessageId: ID of the message containing the entity.
- sourceQuote: Exact quote containing the entity name.
- observations: Historical observations about that entity.
- type: PRICE, FEATURE, RATING, or OTHER.
- value: Exact observation value or a concise faithful extraction.
- observation sourceQuote: Exact supporting text.
- planName: Explicitly named pricing plan, otherwise null.
- currency: Explicitly stated currency, otherwise null.
- billingInterval: Explicitly stated interval, otherwise null.
- seatCount: Explicitly stated number of seats/users, otherwise null.

Return no more than 20 entities and no more than 20 observations
per entity.

If no relevant entities are found, return an empty array.

Return valid JSON only. Do not include markdown or explanations.

REQUIRED JSON STRUCTURE:
{
  "entities": [
    {
      "name": "HubSpot",
      "sourceMessageId": "message-id",
      "sourceQuote": "HubSpot costs $20 per user per month.",
      "observations": [
        {
          "type": "PRICE",
          "value": "$20 per user per month",
          "sourceQuote": "HubSpot costs $20 per user per month.",
          "planName": null,
          "currency": "USD",
          "billingInterval": "monthly",
          "seatCount": null
        }
      ]
    }
  ]
}
`;

export interface HistoricalEntityExtractionResult {
    entities: ValidatedHistoricalEntity[];
    rejectedCount: number;
    rejectedObservationCount: number;
    model: string;
}

export async function extractHistoricalEntities(
    messages: RetrievedMessage[],
    provider: LLMProvider = llm
): Promise<HistoricalEntityExtractionResult> {
    if (messages.length === 0) {
        return {
            entities: [],
            rejectedCount: 0,
            rejectedObservationCount: 0,
            model: "not_requested",
        };
    }

    const response = await provider.chat({
        messages: [
            { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
            {
                role: "user",
                content: `Extract historical entities and observations from these conversation messages:\n\n${JSON.stringify(
                    messages.map((message) => ({
                        id: message.id,
                        role: message.role,
                        content: message.content,
                    }))
                )}`,
            },
        ],
        temperature: 0,
        maxTokens: 2500,
        think: false,
    });

    let parsedJson: unknown;

    try {
        parsedJson = JSON.parse(response.content);
    } catch {
        throw new Error(
            "Historical entity extraction returned invalid JSON."
        );
    }

    const parsed =
        historicalEntityExtractionSchema.safeParse(parsedJson);

    if (!parsed.success) {
        throw new Error(
            "Historical entity extraction returned an invalid schema."
        );
    }

    const validation = validateHistoricalEntities(
        parsed.data.entities,
        messages
    );

    return {
        entities: validation.entities,
        rejectedCount: validation.rejectedEntityCount,
        rejectedObservationCount:
            validation.rejectedObservationCount,
        model: response.model,
    };
}
