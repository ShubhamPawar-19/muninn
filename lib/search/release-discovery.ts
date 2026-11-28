
import type { WebSearchResult } from "./types";

export interface DiscoveredRelease {
  subject: string;
  version: string;
  source: WebSearchResult;
}

export function discoverPostgresRelease(
  results: WebSearchResult[]
): DiscoveredRelease | null {
  for (const result of results) {
    let url: URL;

    try {
      url = new URL(result.url);
    } catch {
      continue;
    }

    // Only accept PostgreSQL's official release announcements.
    if (
      url.hostname !== "www.postgresql.org" &&
      url.hostname !== "postgresql.org"
    ) {
      continue;
    }

    const isReleaseAnnouncement =
      url.pathname.includes("/about/news/") &&
      /postgresql-\d+-released/i.test(url.pathname);

    if (!isReleaseAnnouncement) {
      continue;
    }

    const text = `${result.title}\n${result.content}`;

    const match = text.match(
      /\bPostgreSQL\s+(\d+)\s+Released\b/i
    );

    if (!match) {
      continue;
    }

    return {
      subject: "PostgreSQL",
      version: match[1],
      source: result,
    };
  }

  return null;
}
