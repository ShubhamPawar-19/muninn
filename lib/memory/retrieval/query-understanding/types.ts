
export type SearchIntent =
  | "FACT_LOOKUP"
  | "HISTORICAL_RECALL"
  | "TEMPORAL_LOOKUP"
  | "GENERAL_SEARCH";

export interface TemporalConstraint {
  // Inclusive calendar date: YYYY-MM-DD
  startDate: string | null;

  // Exclusive calendar date: YYYY-MM-DD
  endDate: string | null;

  originalExpression: string | null;
}

export interface RequiredSources {
  memories: boolean;
  conversations: boolean;
  web: boolean;
}

export interface QueryUnderstanding {
  originalQuery: string;
  searchTerms: string[];
  entities: string[];
  intent: SearchIntent;
  temporalConstraint: TemporalConstraint | null;
  requiredSources: RequiredSources;
}
