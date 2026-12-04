
import type { RetrievedMessage } from "../types";
import type {
    HistoricalEntity,
    HistoricalObservation,
} from "./schema";

export type ValidatedHistoricalObservation = HistoricalObservation;

export interface ValidatedHistoricalEntity
    extends Omit<HistoricalEntity, "observations"> {
    sourceRole: RetrievedMessage["role"];
    sourceCreatedAt: Date;
    observations: ValidatedHistoricalObservation[];
}

export interface HistoricalEntityValidationResult {
    entities: ValidatedHistoricalEntity[];
    rejectedEntityCount: number;
    rejectedObservationCount: number;
}
function isObservationGroundedForEntity(
    entity: HistoricalEntity,
    observation: HistoricalObservation,
    sourceContent: string
): boolean {
    const quote = observation.sourceQuote.toLowerCase();
    const entityName = entity.name.toLowerCase();

    // The observation must explicitly identify its entity.
    if (!quote.includes(entityName)) {
        return false;
    }

    // The supporting quote must exist in the original message.
    if (!sourceContent.includes(observation.sourceQuote)) {
        return false;
    }

    // Price values must appear verbatim in their supporting quote.
    if (
        observation.type === "PRICE" &&
        !observation.sourceQuote
            .toLowerCase()
            .includes(observation.value.toLowerCase())
    ) {
        return false;
    }

    return true;
}

export function validateHistoricalEntities(
    entities: HistoricalEntity[],
    messages: RetrievedMessage[]
): HistoricalEntityValidationResult {
    const messageMap = new Map(
        messages.map((message) => [message.id, message])
    );

    const seen = new Set<string>();
    const validated: ValidatedHistoricalEntity[] = [];

    let rejectedEntityCount = 0;
    let rejectedObservationCount = 0;

    for (const entity of entities) {
        const sourceMessage = messageMap.get(entity.sourceMessageId);

        if (
            !sourceMessage ||
            !sourceMessage.content.includes(entity.sourceQuote) ||
            !entity.sourceQuote
                .toLowerCase()
                .includes(entity.name.toLowerCase())
        ) {
            rejectedEntityCount++;
            rejectedObservationCount += entity.observations.length;
            continue;
        }

        const key = `${entity.name.toLowerCase()}::${entity.sourceMessageId}`;

        if (seen.has(key)) {
            rejectedEntityCount++;
            rejectedObservationCount += entity.observations.length;
            continue;
        }

        seen.add(key);

        const validObservations: ValidatedHistoricalObservation[] = [];

        for (const observation of entity.observations) {
            if (
                !isObservationGroundedForEntity(
                    entity,
                    observation,
                    sourceMessage.content
                )
            ) {
                rejectedObservationCount++;
                continue;
            }

            validObservations.push(observation);
        }

        validated.push({
            ...entity,
            observations: validObservations,
            sourceRole: sourceMessage.role,
            sourceCreatedAt: sourceMessage.createdAt,
        });
    }

    return {
        entities: validated,
        rejectedEntityCount,
        rejectedObservationCount,
    };
}
