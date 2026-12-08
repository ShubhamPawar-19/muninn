
import type {
  WebSearchInput,
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
} from "./types";

interface TavilyResult {
  title?: unknown;
  url?: unknown;
  content?: unknown;
  score?: unknown;
  published_date?: unknown;
}

interface TavilyApiResponse {
  query?: unknown;
  results?: unknown;
  response_time?: unknown;
}

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const DEFAULT_MAX_RESULTS = 5;
const MAX_RESULTS = 10;
const TIMEOUT_MS = 15_000;

function normalizeResult(result: TavilyResult): WebSearchResult | null {
  if (
    typeof result.title !== "string" ||
    typeof result.url !== "string" ||
    typeof result.content !== "string"
  ) {
    return null;
  }

  let url: URL;

  try {
    url = new URL(result.url);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }

  return {
    title: result.title,
    url: url.toString(),
    content: result.content,
    score:
      typeof result.score === "number" && Number.isFinite(result.score)
        ? result.score
        : 0,
    publishedDate:
      typeof result.published_date === "string"
        ? result.published_date
        : null,
  };
}

function normalizeIncludedDomains(domains?: string[]): string[] {
  if (!domains?.length) return [];

  const normalized = new Set<string>();

  for (const domain of domains) {
    const value = domain.trim().toLowerCase();

    if (!value) continue;

    // Only accept hostnames, not URLs, paths, ports, or wildcard patterns.
    if (
      value.length > 253 ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
        value
      )
    ) {
      throw new Error(`Invalid Tavily include domain: ${domain}`);
    }

    normalized.add(value);
  }

  return [...normalized];
}

export class TavilySearchProvider implements WebSearchProvider {
  async search(input: WebSearchInput): Promise<WebSearchResponse> {
    const apiKey = process.env.TAVILY_API_KEY;

    if (!apiKey) {
      throw new Error("TAVILY_API_KEY is not configured.");
    }

    const query = input.query.trim();

    if (!query) {
      throw new Error("A web search query is required.");
    }

    if (query.length > 500) {
      throw new Error("Web search query cannot exceed 500 characters.");
    }

    const maxResults = Math.min(
      Math.max(Math.floor(input.maxResults ?? DEFAULT_MAX_RESULTS), 1),
      MAX_RESULTS
    );

    const includeDomains = normalizeIncludedDomains(input.includeDomains);

    const requestBody = {
      query,
      search_depth: "basic",
      topic: "general",
      max_results: maxResults,
      include_answer: false,
      include_raw_content: false,
      include_published_date: true,
      ...(includeDomains.length > 0
        ? { include_domains: includeDomains }
        : {}),
    };

    const response = await fetch(TAVILY_SEARCH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      const errorBody = await response.text();

      throw new Error(
        `Tavily API error (${response.status}): ${errorBody.slice(0, 500)}`
      );
    }

    const data = (await response.json()) as TavilyApiResponse;

    if (!Array.isArray(data.results)) {
      throw new Error("Tavily returned an invalid results payload.");
    }

    const results = (data.results as TavilyResult[])
      .map(normalizeResult)
      .filter((result): result is WebSearchResult => result !== null);

    return {
      query,
      results,
      responseTime:
        typeof data.response_time === "number"
          ? data.response_time
          : null,
    };
  }
}
