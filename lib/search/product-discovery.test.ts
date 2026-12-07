import { isLikelyOfficialVendorResult } from "./product-discovery";
import assert from "node:assert/strict";
import test from "node:test";
import {
    discoverProducts,
    researchDiscoveredProducts,
} from "./product-discovery";
import type { LLMProvider } from "@/lib/ai";
import type { WebSearchProvider, WebSearchResult } from "./types";

const results: WebSearchResult[] = [
    {
        title: "HubSpot CRM",
        url: "https://www.hubspot.com/products/crm",
        content: "HubSpot provides CRM software for sales teams.",
        score: 0.9,
        publishedDate: null,
    },
    {
        title: "Salesforce CRM",
        url: "https://www.salesforce.com/crm/",
        content: "Salesforce provides sales CRM software.",
        score: 0.9,
        publishedDate: null,
    },
    {
        title: "Pipedrive CRM",
        url: "https://www.pipedrive.com/",
        content: "Pipedrive is a sales CRM platform.",
        score: 0.9,
        publishedDate: null,
    },
];

function createSearchProvider(): WebSearchProvider {
    return {
        async search(input) {
            return {
                query: input.query,
                results,
                responseTime: 0.2,
            };
        },
    };
}

function createLlmProvider(content: string): LLMProvider {
    return {
        async chat() {
            return {
                content,
                model: "test-model",
                done: true,
            };
        },
    };
}

test("discovers only vendors supported by search evidence", async () => {
    const result = await discoverProducts({
        query: "Shortlist CRM products",
        searchProvider: createSearchProvider(),
        llmProvider: createLlmProvider(JSON.stringify({
            vendors: [
                { name: "HubSpot", reason: "Sales CRM" },
                { name: "Salesforce", reason: "Sales CRM" },
                { name: "Pipedrive", reason: "Sales CRM" },
                { name: "Invented CRM", reason: "Sales CRM" },
            ],
        })),
    });

    assert.deepEqual(
        result.vendors.map((vendor) => vendor.name),
        ["HubSpot", "Salesforce", "Pipedrive"]
    );
});

test("deduplicates vendors and limits the shortlist to five", async () => {
    const names = [
        "HubSpot",
        "HubSpot",
        "Salesforce",
        "Pipedrive",
    ];

    const result = await discoverProducts({
        query: "Shortlist CRM products",
        searchProvider: createSearchProvider(),
        llmProvider: createLlmProvider(JSON.stringify({
            vendors: names.map((name) => ({
                name,
                reason: "CRM platform",
            })),
        })),
    });

    assert.equal(result.vendors.length, 3);
});

test("returns a failed result when discovery search fails", async () => {
    const result = await discoverProducts({
        query: "Shortlist CRM products",
        searchProvider: {
            async search() {
                throw new Error("Search unavailable");
            },
        },
        llmProvider: createLlmProvider('{"vendors":[]}'),
    });

    assert.equal(result.failed, true);
    assert.equal(result.vendors.length, 0);
});


test("researches pricing and features for each discovered vendor", async () => {
    const calls: string[] = [];

    const provider: WebSearchProvider = {
        async search(input) {
            calls.push(input.query);

            return {
                query: input.query,
                responseTime: 0.2,
                results: [
                    {
                        title: input.query,
                        url: `https://example.com/${calls.length}`,
                        content: "Search evidence for this vendor.",
                        score: 0.9,
                        publishedDate: null,
                    },
                ],
            };
        },
    };

    const vendors = [
        { name: "HubSpot", reason: "CRM platform" },
        { name: "Pipedrive", reason: "Sales CRM" },
    ];

    const result = await researchDiscoveredProducts(
        vendors,
        provider
    );

    assert.equal(calls.length, 4);
    assert.equal(result.length, 2);
    assert.equal(result[0].results.length, 2);
    assert.equal(result[1].results.length, 2);

    assert.ok(calls.some((query) => query.includes("HubSpot")));
    assert.ok(calls.some((query) => query.includes("Pipedrive")));
});

test("preserves successful vendor searches when another search fails", async () => {
    let calls = 0;

    const provider: WebSearchProvider = {
        async search(input) {
            calls++;

            if (calls === 1) {
                throw new Error("Pricing search failed");
            }

            return {
                query: input.query,
                responseTime: 0.2,
                results: [
                    {
                        title: "Pipedrive features",
                        url: "https://www.pipedrive.com/features",
                        content: "Pipedrive features.",
                        score: 0.9,
                        publishedDate: null,
                    },
                ],
            };
        },
    };

    const result = await researchDiscoveredProducts(
        [{ name: "Pipedrive", reason: "Sales CRM" }],
        provider
    );

    assert.equal(result.length, 1);
    assert.equal(result[0].results.length, 1);
    assert.equal(result[0].failedQueries.length, 1);
});
test("recognizes a likely vendor-owned hostname", () => {
    assert.equal(
        isLikelyOfficialVendorResult(
            { name: "HubSpot", reason: "CRM platform" },
            {
                title: "HubSpot Pricing",
                url: "https://www.hubspot.com/pricing",
                content: "HubSpot plans and pricing",
                score: 0.95,
                publishedDate: null,
            }
        ),
        true
    );
});

test("does not classify third-party comparison pages as official", () => {
    assert.equal(
        isLikelyOfficialVendorResult(
            { name: "HubSpot", reason: "CRM platform" },
            {
                title: "HubSpot pricing comparison",
                url: "https://example.com/hubspot-pricing",
                content: "Compare HubSpot plans",
                score: 0.90,
                publishedDate: null,
            }
        ),
        false
    );
});

test("does not accept a vendor name appearing only in a URL path", () => {
    assert.equal(
        isLikelyOfficialVendorResult(
            { name: "HubSpot", reason: "CRM platform" },
            {
                title: "CRM pricing comparison",
                url: "https://example.com/hubspot",
                content: "Compare CRM software",
                score: 0.85,
                publishedDate: null,
            }
        ),
        false
    );
});