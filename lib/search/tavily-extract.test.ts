
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { TavilyExtractProvider } from "./tavily-extract";

describe("TavilyExtractProvider", () => {
    const provider = new TavilyExtractProvider();

    it("extracts page content from multiple URLs", async (t) => {
        process.env.TAVILY_API_KEY = "test-key";

        t.mock.method(globalThis, "fetch", async () =>
            new Response(
                JSON.stringify({
                    results: [
                        {
                            url: "https://example.com/pricing",
                            raw_content: "Pricing starts at $20/month.",
                        },
                        {
                            url: "https://example.com/features",
                            raw_content: "Includes workflow automation.",
                        },
                    ],
                    failed_results: [],
                    response_time: 1.2,
                }),
                { status: 200 }
            )
        );

        const result = await provider.extract({
            urls: [
                "https://example.com/pricing",
                "https://example.com/features",
            ],
        });

        assert.equal(result.results.length, 2);
        assert.equal(
            result.results[0].rawContent,
            "Pricing starts at $20/month."
        );
        assert.deepEqual(result.failedUrls, []);
        assert.equal(result.responseTime, 1.2);
    });

    it("deduplicates URLs before sending the request", async (t) => {
        process.env.TAVILY_API_KEY = "test-key";

        let requestBody: Record<string, unknown> | undefined;

        t.mock.method(
            globalThis,
            "fetch",
            async (_url: string | URL | Request, options?: RequestInit) => {
                requestBody = JSON.parse(options?.body as string);

                return new Response(
                    JSON.stringify({
                        results: [],
                        failed_results: [],
                    }),
                    { status: 200 }
                );
            }
        );

        await provider.extract({
            urls: [
                "https://example.com/pricing",
                "https://example.com/pricing",
            ],
        });

        assert.deepEqual(requestBody?.urls, [
            "https://example.com/pricing",
        ]);
    });

    it("preserves successful results when some URLs fail", async (t) => {
        process.env.TAVILY_API_KEY = "test-key";

        t.mock.method(globalThis, "fetch", async () =>
            new Response(
                JSON.stringify({
                    results: [
                        {
                            url: "https://example.com/pricing",
                            raw_content: "Pricing information",
                        },
                    ],
                    failed_results: [
                        {
                            url: "https://example.com/features",
                            error: "Extraction failed",
                        },
                    ],
                }),
                { status: 200 }
            )
        );

        const result = await provider.extract({
            urls: [
                "https://example.com/pricing",
                "https://example.com/features",
            ],
        });

        assert.equal(result.results.length, 1);
        assert.deepEqual(result.failedUrls, [
            "https://example.com/features",
        ]);
    });

    it("rejects invalid URLs", async () => {
        process.env.TAVILY_API_KEY = "test-key";

        await assert.rejects(
            () =>
                provider.extract({
                    urls: ["javascript:alert(1)"],
                }),
            /Invalid URL|Unsupported URL protocol/
        );
    });

    it("throws when Tavily returns an API error", async (t) => {
        process.env.TAVILY_API_KEY = "test-key";

        t.mock.method(globalThis, "fetch", async () =>
            new Response("Unauthorized", { status: 401 })
        );

        await assert.rejects(
            () =>
                provider.extract({
                    urls: ["https://example.com"],
                }),
            /Tavily Extract API error \(401\)/
        );
    });
});
