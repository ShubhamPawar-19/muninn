import type { ResearchDimension } from "@/lib/search/types";
import type { ResearchBrief } from "./types";

const CATEGORY_PATTERNS: Array<{
    category: string;
    pattern: RegExp;
}> = [
    { category: "CRM", pattern: /\bCRM\b|customer relationship management/i },
    { category: "PROJECT MANAGEMENT", pattern: /\bproject management\b/i },
    { category: "HELPDESK", pattern: /\bhelpdesk\b|help desk|customer support software/i },
    { category: "EMAIL MARKETING", pattern: /\bemail marketing\b/i },
    { category: "ERP", pattern: /\bERP\b|enterprise resource planning/i },
];

const NUMBER_WORDS: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
};

function parseNumber(value: string): number | null {
    const normalized = value.toLowerCase().trim();

    if (/^\d+$/.test(normalized)) {
        const parsed = Number(normalized);
        return Number.isSafeInteger(parsed) && parsed > 0
            ? parsed
            : null;
    }

    return NUMBER_WORDS[normalized] ?? null;
}

function extractProductCount(query: string): number | null {
    const match = query.match(
        /\b(?:shortlist|compare|research|find|recommend|identify)\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:(?:best|top)\s+)?(?:[\w-]+\s+){0,2}(?:tools?|products?|platforms?|solutions?|software)\b/i
    );

    return match ? parseNumber(match[1]) : null;
}

function extractTeamSize(query: string): number | null {
    const patterns = [
        /\bfor\s+(?:a\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)[-\s]+person\s+(?:[\w-]+\s+){0,3}team\b/i,
        /\bteam\s+of\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i,
        /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:sales\s+)?(?:reps|representatives|agents|employees|users)\b/i,
    ];

    for (const pattern of patterns) {
        const match = query.match(pattern);

        if (match) {
            return parseNumber(match[1]);
        }
    }

    return null;
}

const REQUIREMENT_PATTERNS: RegExp[] = [
    /\bWhatsApp integration\b/gi,
    /\blead assignment\b/gi,
    /\bfollow[- ]up automation\b/gi,
    /\blead management\b/gi,
    /\bworkflow automation\b/gi,
    /\bemail integration\b/gi,
    /\bcalendar integration\b/gi,
    /\bcall tracking\b/gi,
    /\bround[- ]robin assignment\b/gi,
    /\bautomation\b/gi,
];

function extractRequirements(query: string): string[] {
    const found = new Map<string, string>();

    for (const pattern of REQUIREMENT_PATTERNS) {
        for (const match of query.matchAll(pattern)) {
            const value = match[0].trim();
            const key = value.toLowerCase();

            if (!found.has(key)) {
                found.set(key, value);
            }
        }
    }

    const requirements = [...found.values()];

    return requirements.filter((requirement) => {
        if (requirement.toLowerCase() === "automation") {
            return !requirements.some(
                (other) =>
                    other.toLowerCase() !== "automation" &&
                    other.toLowerCase().includes("automation")
            );
        }

        return true;
    });
}

function extractResearchDimensions(
    query: string
): ResearchDimension[] {
    const dimensions: ResearchDimension[] = [];

    const patterns: Array<{
        dimension: ResearchDimension;
        pattern: RegExp;
    }> = [
        {
            dimension: "PRICING",
            pattern: /\bpricing|price|cost|billing|plans?\b/i,
        },
        {
            dimension: "FEATURES",
            pattern: /\bfeatures?|capabilities\b/i,
        },
        {
            dimension: "USER_LIMITS",
            pattern: /\buser limits?|seat limits?|team limits?|contact limits?|record limits?|usage limits?\b/i,
        },
        {
            dimension: "RESTRICTIONS",
            pattern: /\brestrictions?|limitations?|constraints?|add-ons?|feature availability\b/i,
        },
    ];

    for (const { dimension, pattern } of patterns) {
        if (pattern.test(query)) {
            dimensions.push(dimension);
        }
    }

    return dimensions;
}

function extractCategory(query: string): string | null {
    for (const { category, pattern } of CATEGORY_PATTERNS) {
        if (pattern.test(query)) {
            return category;
        }
    }

    return null;
}

export function buildResearchBrief(query: string): ResearchBrief {
    return {
        originalQuery: query,
        category: extractCategory(query),
        requestedProductCount: extractProductCount(query),
        teamSize: extractTeamSize(query),
        requirements: extractRequirements(query),
        researchDimensions: extractResearchDimensions(query),
    };
}