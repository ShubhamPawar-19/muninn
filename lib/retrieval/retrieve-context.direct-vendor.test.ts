import assert from "node:assert/strict";
import test from "node:test";

import type { WebSearchProvider, WebSearchResult } from "@/lib/search/types";
import { retrieveContext } from "./retrieve-context";

test("routes direct vendor pricing questions through shared vendor research", async () => {
    const generalResult: WebSearchResult = {
        title: "HubSpot CRM Starter pricing overview",
        url: "https://example.com/hubspot-crm-pricing",
        content: "HubSpot CRM offers Starter plans with monthly billing.",
        score: 0.9,
        publishedDate: null,
    };

    const officialCandidate: WebSearchResult = {
        title: "HubSpot Pricing",
        url: "https://www.hubspot.com/pricing",
        content: "HubSpot pricing and plans.",
        score: 0.95,
        publishedDate: null,
        vendorName: "HubSpot CRM",
        sourceKind: "LIKELY_VENDOR_OWNED",
    };

    const searchCalls: string[] = [];
    let researchCall: {
        vendorName: string;
        intent: string;
    } | null = null;

    const provider: WebSearchProvider = {
        async search(input) {
            searchCalls.push(input.query);

            return {
                query: input.query,
                results: [generalResult],
                responseTime: 0.2,
            };
        },
    };

    const result = await retrieveContext(
        {
            userId: "nonexistent-user",
            query: "What is HubSpot CRM's current Starter plan pricing? I need monthly billing, the cost for 5 users, and the official pricing page as evidence.",
            referenceDate: new Date("2026-12-08T10:00:00.000Z"),
            timeZone: "Asia/Kolkata",
            currentMessageId: "test-current-message",
        },
        {
            webSearchProvider: provider,
            vendorResearcher: async ({ vendors, intent }) => {
                researchCall = {
                    vendorName: vendors[0].name,
                    intent,
                };

                return [
                    {
                        vendor: vendors[0],
                        results: [officialCandidate],
                        officialResults: [officialCandidate],
                        unverifiedResults: [],
                        failedQueries: [],
                        responseTime: 0.3,
                    },
                ];
            },
        }
    );

    assert.equal(searchCalls.length, 1);
    assert.deepEqual(researchCall, {
        vendorName: "HubSpot CRM",
        intent: "PRICING",
    });
    assert.equal(result.evidence.webResults.length, 2);
    assert.ok(
        result.evidence.webResults.some(
            (item) => item.url === officialCandidate.url
        )
    );
});

test("runs vendor research for explicit feature requirements without dimension keywords", async () => {
    const generalResult: WebSearchResult = {
        title: "HubSpot CRM",
        url: "https://example.com/hubspot",
        content: "HubSpot CRM supports sales teams.",
        score: 0.9,
        publishedDate: null,
    };

    const provider: WebSearchProvider = {
        async search(input) {
            return {
                query: input.query,
                results: [generalResult],
                responseTime: 0.2,
            };
        },
    };

    let researchCalled = false;
    let receivedDimensions: string[] | undefined;

    await retrieveContext(
        {
            userId: "nonexistent-user",
            query: "Does HubSpot CRM support WhatsApp integration, lead assignment, and follow-up automation?",
            referenceDate: new Date("2026-12-15T10:00:00.000Z"),
            timeZone: "Asia/Kolkata",
            currentMessageId: "test-current-message",
        },
        {
            webSearchProvider: provider,
            vendorResearcher: async ({ dimensions }) => {
                researchCalled = true;
                receivedDimensions = dimensions;

                return [];
            },
        }
    );

    assert.equal(researchCalled, true);
    assert.ok(receivedDimensions?.includes("FEATURES"));
});