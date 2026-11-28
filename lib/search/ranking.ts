
import type { WebSearchResult } from "./types";

export interface RankedWebResult extends WebSearchResult {
  ranking: {
    relevanceScore: number;
    authorityScore: number;
    freshnessScore: number | null;
    finalScore: number;
  };
}

export interface RankWebResultsInput {
  results: WebSearchResult[];
  referenceDate: Date;
  trustedDomains?: string[];
}

const WEIGHTS = {
  relevance: 0.4,
  authority: 0.35,
  freshness: 0.25,
};

const FRESHNESS_HALF_LIFE_DAYS = 365;

function normalizeDomain(domain: string): string {
  return domain.toLowerCase().trim().replace(/^www\./, "");
}

function getAuthorityScore(
  url: string,
  trustedDomains: string[]
): number {
  const hostname = normalizeDomain(new URL(url).hostname);

  const isTrusted = trustedDomains.some((domain) => {
    const trusted = normalizeDomain(domain);

    return hostname === trusted || hostname.endsWith(`.${trusted}`);
  });

  if (isTrusted) return 1;

  // These are weak baseline signals, not proof of trustworthiness.
  if (hostname.endsWith(".gov") || hostname.endsWith(".gov.in")) {
    return 0.85;
  }

  if (hostname.endsWith(".edu") || hostname.endsWith(".edu.in")) {
    return 0.8;
  }

  return 0.5;
}

function getFreshnessScore(
  publishedDate: string | null,
  referenceDate: Date
): number | null {
  if (!publishedDate) return null;

  const timestamp = Date.parse(publishedDate);

  if (!Number.isFinite(timestamp)) return null;

  const ageInDays = Math.max(
    0,
    (referenceDate.getTime() - timestamp) / (1000 * 60 * 60 * 24)
  );

  return Math.pow(0.5, ageInDays / FRESHNESS_HALF_LIFE_DAYS);
}

export function rankWebResults({
  results,
  referenceDate,
  trustedDomains = [],
}: RankWebResultsInput): RankedWebResult[] {
  if (!Number.isFinite(referenceDate.getTime())) {
    throw new Error("A valid reference date is required.");
  }

  const ranked = results.map((result, index) => {
    const relevanceScore = Math.min(
      1,
      Math.max(0, Number.isFinite(result.score) ? result.score : 0)
    );

    const authorityScore = getAuthorityScore(
      result.url,
      trustedDomains
    );

    const freshnessScore = getFreshnessScore(
      result.publishedDate,
      referenceDate
    );

    // Missing publication dates do not receive a freshness penalty.
    // The remaining weights are normalized to sum to 1.
    const availableWeight =
      WEIGHTS.relevance +
      WEIGHTS.authority +
      (freshnessScore === null ? 0 : WEIGHTS.freshness);

    const finalScore =
      (
        relevanceScore * WEIGHTS.relevance +
        authorityScore * WEIGHTS.authority +
        (freshnessScore ?? 0) * (
          freshnessScore === null ? 0 : WEIGHTS.freshness
        )
      ) / availableWeight;

    return {
      ...result,
      ranking: {
        relevanceScore,
        authorityScore,
        freshnessScore,
        finalScore,
      },
      originalIndex: index,
    };
  });

  return ranked
    .sort(
      (a, b) =>
        b.ranking.finalScore - a.ranking.finalScore ||
        a.originalIndex - b.originalIndex
    )
    .map(({ originalIndex: _originalIndex, ...result }) => result);
}
