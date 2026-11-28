
import "dotenv/config";
import { rankWebResults } from "../lib/search/ranking";
import { TavilySearchProvider } from "../lib/search/tavily";

const QUERIES = [
    "PostgreSQL latest release features",
    "PostgreSQL official supported versions latest major version",
    "PostgreSQL latest major release official announcement",
    "PostgreSQL latest release version features official release announcement release notes",
];

async function main() {
    const provider = new TavilySearchProvider();

    const trustedDomains = (
        process.env.MUNINN_TRUSTED_DOMAINS ?? ""
    )
        .split(",")
        .map((domain) => domain.trim())
        .filter(Boolean);

    for (const query of QUERIES) {
        const result = await provider.search({
            query,
            maxResults: 5,
        });

        const rankedResults = rankWebResults({
            results: result.results,
            referenceDate: new Date(),
            trustedDomains,
        });

        console.log("\n" + "#".repeat(90));
        console.log("QUERY:", query);
        console.log("Response time:", result.responseTime);
        console.log("Results:", result.results.length);
        console.log("#".repeat(90));

        console.log("\n--- RAW TAVILY ORDER ---");

        for (const [index, item] of result.results.entries()) {
            console.log(`\n[${index + 1}] ${item.title}`);
            console.log("URL:", item.url);
            console.log("Relevance:", item.score);
            console.log("Published:", item.publishedDate ?? "Unknown");
            console.log("Content:", item.content.slice(0, 350));
        }

        console.log("\n--- MUNINN RANKED ORDER ---");

        for (const [index, item] of rankedResults.entries()) {
            console.log(
                `\n[${index + 1}] ${item.title}`
            );
            console.log("URL:", item.url);
            console.log("Relevance:", item.ranking.relevanceScore);
            console.log("Authority:", item.ranking.authorityScore);
            console.log("Freshness:", item.ranking.freshnessScore);
            console.log("Final score:", item.ranking.finalScore);
        }
    }
}

main().catch((error) => {
    console.error("Tavily comparison failed:", error);
    process.exitCode = 1;
});
