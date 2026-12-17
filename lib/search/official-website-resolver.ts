
import { getDomain } from "tldts";
import type { WebSearchResult } from "./types";

export interface WebsiteCandidate {
  domain: string;
  websiteUrl: string;
  searchResultUrls: string[];
  titles: string[];
  mentions: number;
}

function normalizeHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);

    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }

    if (
      url.username ||
      url.password ||
      !url.hostname ||
      url.hostname === "localhost"
    ) {
      return null;
    }

    return url;
  } catch {
    return null;
  }
}

export function extractDomainCandidate(
  value: string
): string | null {
  const url = normalizeHttpUrl(value);

  if (!url) return null;

  const domain = getDomain(url.hostname, {
    extractHostname: true,
  });

  return domain ?? null;
}

export function discoverWebsiteCandidates(
  results: WebSearchResult[]
): WebsiteCandidate[] {
  const candidates = new Map<string, WebsiteCandidate>();

  for (const result of results) {
    const url = normalizeHttpUrl(result.url);

    if (!url) continue;

    const domain = extractDomainCandidate(result.url);

    if (!domain) continue;

    const existing = candidates.get(domain);

    if (existing) {
      existing.mentions++;

      if (!existing.searchResultUrls.includes(result.url)) {
        existing.searchResultUrls.push(result.url);
      }

      if (!existing.titles.includes(result.title)) {
        existing.titles.push(result.title);
      }

      continue;
    }

    candidates.set(domain, {
      domain,
      websiteUrl: `${url.protocol}//${url.host}`,
      searchResultUrls: [result.url],
      titles: [result.title],
      mentions: 1,
    });
  }

  return [...candidates.values()].sort(
    (a, b) => b.mentions - a.mentions
  );
}
