
export type ResearchSourceKind =
  | "DISCOVERY"
  | "LIKELY_VENDOR_OWNED"
  | "UNVERIFIED";

export type ResearchDimension =
  | "PRICING"
  | "FEATURES"
  | "USER_LIMITS"
  | "RESTRICTIONS";

export interface WebSearchInput {
  query: string;
  maxResults?: number;
  includeDomains?: string[];
}

export interface WebSearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
  publishedDate: string | null;

  vendorName?: string | null;
  sourceKind?: ResearchSourceKind;
  researchDimension?: ResearchDimension | null;

  // True only when the result matches a manually curated vendor domain.
  officialOwnershipVerified?: boolean;
}

export interface WebSearchResponse {
  query: string;
  results: WebSearchResult[];
  responseTime: number | null;
}

export interface WebSearchProvider {
  search(input: WebSearchInput): Promise<WebSearchResponse>;
}
