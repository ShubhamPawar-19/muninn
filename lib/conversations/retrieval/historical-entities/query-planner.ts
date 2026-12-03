
import type { ValidatedHistoricalEntity } from "./validators";

const PRICING_PATTERNS = [
  /\bpricing\b/i,
  /\bprices?\b/i,
  /\bcosts?\b/i,
  /\bplans?\b/i,
];

const UPDATE_PATTERNS = [
  /\bshipped\b/i,
  /\breleased\b/i,
  /\bupdates?\b/i,
  /\bnew features?\b/i,
  /\bwhat'?s new\b/i,
  /\bchanged\b/i,
];

export interface HistoricalResearchQuery {
  entityName: string;
  sourceMessageId: string;
  sourceRole: string;
  sourceCreatedAt: Date;
  queryType: "PRICING" | "UPDATES";
  query: string;
}

export function planHistoricalResearchQueries(
  entities: ValidatedHistoricalEntity[],
  originalQuery: string
): HistoricalResearchQuery[] {
  const asksPricing = PRICING_PATTERNS.some((pattern) =>
    pattern.test(originalQuery)
  );

  const asksUpdates = UPDATE_PATTERNS.some((pattern) =>
    pattern.test(originalQuery)
  );

  const queryTypes: HistoricalResearchQuery["queryType"][] = [];

  if (asksPricing) queryTypes.push("PRICING");
  if (asksUpdates) queryTypes.push("UPDATES");

  // If neither pattern matches, perform general current research.
  if (queryTypes.length === 0) {
    queryTypes.push("UPDATES");
  }

  return entities.flatMap((entity) =>
    queryTypes.map((queryType) => ({
      entityName: entity.name,
      sourceMessageId: entity.sourceMessageId,
      sourceRole: entity.sourceRole,
      sourceCreatedAt: entity.sourceCreatedAt,
      queryType,
      query:
        queryType === "PRICING"
          ? `${entity.name} current pricing official pricing page`
          : `${entity.name} latest product updates official release notes`,
    }))
  );
}
