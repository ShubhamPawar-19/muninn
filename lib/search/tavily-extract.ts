export interface WebPageExtractionInput {
  urls: string[];
  query?: string;
}

export interface WebPageExtractionResult {
  url: string;
  rawContent: string;
}

export interface WebPageExtractionResponse {
  results: WebPageExtractionResult[];
  failedUrls: string[];
  responseTime: number | null;
}

interface TavilyExtractResult {
  url?: unknown;
  raw_content?: unknown;
}

interface TavilyFailedResult {
  url?: unknown;
}

interface TavilyExtractApiResponse {
  results?: unknown;
  failed_results?: unknown;
  response_time?: unknown;
}

const TAVILY_EXTRACT_URL = "https://api.tavily.com/extract";
const MAX_URLS = 20;
const TIMEOUT_MS = 30_000;

function normalizeUrl(value: string): string {
  const url = new URL(value.trim());

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Unsupported URL protocol: ${value}`);
  }

  url.hash = "";
  return url.toString();
}

export class TavilyExtractProvider {
  async extract(
    input: WebPageExtractionInput
  ): Promise<WebPageExtractionResponse> {
    const apiKey = process.env.TAVILY_API_KEY;

    if (!apiKey) {
      throw new Error("TAVILY_API_KEY is not configured.");
    }

    if (!input.urls.length) {
      throw new Error("At least one URL is required.");
    }

    const urls = [
      ...new Set(input.urls.map(normalizeUrl)),
    ];

    if (urls.length > MAX_URLS) {
      throw new Error(`Cannot extract more than ${MAX_URLS} URLs.`);
    }

    const query = input.query?.trim();

    const response = await fetch(TAVILY_EXTRACT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        urls,
        extract_depth: "basic",
        ...(query ? { query } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      const errorBody = await response.text();

      throw new Error(
        `Tavily Extract API error (${response.status}): ${errorBody.slice(0, 500)}`
      );
    }

    const data = (await response.json()) as TavilyExtractApiResponse;

    if (!Array.isArray(data.results)) {
      throw new Error("Tavily Extract returned an invalid results payload.");
    }

    const results = (data.results as TavilyExtractResult[])
      .filter(
        (result): result is {
          url: string;
          raw_content: string;
        } =>
          typeof result.url === "string" &&
          typeof result.raw_content === "string"
      )
      .map((result) => ({
        url: result.url,
        rawContent: result.raw_content,
      }));

    const failedUrls = Array.isArray(data.failed_results)
      ? (data.failed_results as TavilyFailedResult[])
          .filter(
            (result): result is { url: string } =>
              typeof result.url === "string"
          )
          .map((result) => result.url)
      : [];

    return {
      results,
      failedUrls,
      responseTime:
        typeof data.response_time === "number"
          ? data.response_time
          : null,
    };
  }
}
