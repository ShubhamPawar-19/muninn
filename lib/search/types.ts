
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
}

export interface WebSearchResponse {
  query: string;
  results: WebSearchResult[];
  responseTime: number | null;
}

export interface WebSearchProvider {
  search(input: WebSearchInput): Promise<WebSearchResponse>;
}
