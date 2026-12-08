import type { QueryUnderstanding } from "@/lib/memory/retrieval/query-understanding/types";

const RELEASE_PATTERNS = [
  /\blatest\b/i,
  /\brelease\b/i,
  /\bversion\b/i,
  /\bfeatures\b/i,
  /\bshipped\b/i,
  /\blaunched\b/i,
  /\bwhat's new\b/i,
  /\bupdates?\b/i,
];

const PRICING_PATTERNS = [
  /\bpricing\b/i,
  /\bprice\b/i,
  /\bcost\b/i,
  /\bplans?\b/i,
];

const ENTITY_STOP_WORDS = new Set([
  "on", "in", "at", "the", "what", "when",
  "where", "who", "how", "has", "have",
  "did", "does", "is", "are", "we", "i",
]);

const NON_VENDOR_ENTITY_NAMES = new Set([
  "starter", "professional", "enterprise", "free", "basic",
  "standard", "premium", "plus", "pro", "growth", "team",
]);

const WEEKDAYS = new Set([
  "monday", "tuesday", "wednesday", "thursday",
  "friday", "saturday", "sunday",
]);

function getSubject(understanding: QueryUnderstanding): string {
  const entities = understanding.entities.filter((entity) => {
    const firstWord = entity.toLowerCase().split(/\s+/)[0];

    return (
      !ENTITY_STOP_WORDS.has(firstWord) &&
      !WEEKDAYS.has(firstWord)
    );
  });

  if (entities.length > 0) {
    return entities.join(" ");
  }

  return understanding.searchTerms.slice(0, 4).join(" ");
}

export function planWebSearchQuery(
  understanding: QueryUnderstanding
): string | null {
  if (!understanding.requiredSources.web) {
    return null;
  }

  const originalQuery = understanding.originalQuery;
  const subject = getSubject(understanding);

  if (!subject) {
    return originalQuery;
  }

  if (PRICING_PATTERNS.some((pattern) => pattern.test(originalQuery))) {
    const vendorEntity = understanding.entities.find((entity) => {
      const normalized = entity.toLowerCase().trim();
      const firstWord = normalized.split(/\s+/)[0];

      return (
        Boolean(normalized) &&
        !ENTITY_STOP_WORDS.has(firstWord) &&
        !WEEKDAYS.has(firstWord) &&
        !NON_VENDOR_ENTITY_NAMES.has(normalized)
      );
    });

    const pricingSubject = vendorEntity ?? subject;

    return `${pricingSubject} current pricing plans monthly billing official pricing page`;
  }

  const asksForLatestVersion =
    /\b(latest|newest|current)\b/i.test(originalQuery) &&
    /\b(version|release|major)\b/i.test(originalQuery);

  if (asksForLatestVersion) {
    return `${subject} latest major release official announcement`;
  }

  if (RELEASE_PATTERNS.some((pattern) => pattern.test(originalQuery))) {
    return `${subject} latest release official release notes`;
  }

  return originalQuery;
}

export function planReleaseDetailsQuery(
  subject: string,
  discoveredVersion: string
): string | null {
  const normalizedSubject = subject.trim();
  const normalizedVersion = discoveredVersion.trim();

  if (!normalizedSubject || !normalizedVersion) {
    return null;
  }

  // Only accept conventional major-version identifiers.
  if (!/^\d+(?:\.\d+)?$/.test(normalizedVersion)) {
    return null;
  }

  return `${normalizedSubject} ${normalizedVersion} release notes features`;
}
