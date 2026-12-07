export type ResearchSourceKind =
  | "DISCOVERY"
  | "LIKELY_VENDOR_OWNED"
  | "UNVERIFIED";

export interface WebSearchInput {
  query: string;
  maxResults?: number;
}

export interface WebSearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
  publishedDate: string | null;

  vendorName?: string | null;
  sourceKind?: ResearchSourceKind;
}

export interface WebSearchResponse {
  query: string;
  results: WebSearchResult[];
  responseTime: number | null;
}

export interface WebSearchProvider {
  search(input: WebSearchInput): Promise<WebSearchResponse>;
}