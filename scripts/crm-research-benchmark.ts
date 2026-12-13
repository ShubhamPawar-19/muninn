
import dotenv from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import type {
  WebSearchInput,
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
} from "../lib/search/types";

async function main() {
  dotenv.config({ path: ".env" });

  // Load application modules only after .env has been loaded.
  const [
    { TavilySearchProvider },
    { discoverProducts, researchVendors },
    { extractResearchObservations },
    { memoryLlm },
  ] = await Promise.all([
    import("../lib/search/tavily"),
    import("../lib/search/product-discovery"),
    import("../lib/research-observations/extractor"),
    import("../lib/ai"),
  ]);

  if (!process.env.TAVILY_API_KEY) {
    throw new Error("TAVILY_API_KEY is not configured in .env");
  }

  const query =
    "Research CRM software for real estate agencies. Identify leading CRM platforms and explain why each is relevant.";

  const tavily = new TavilySearchProvider();

  const recordedSearches: Array<{
    input: WebSearchInput;
    response: WebSearchResponse;
  }> = [];

  const recordingProvider: WebSearchProvider = {
    async search(input) {
      const response = await tavily.search(input);

      recordedSearches.push({
        input: { ...input },
        response,
      });

      return response;
    },
  };

  console.log("Muninn CRM research benchmark");
  console.log("--------------------------------");
  console.log("Query:", query);
  console.log("Memory LLM provider:", process.env.MEMORY_LLM_PROVIDER);
  console.log("Groq model:", process.env.GROQ_MODEL ?? "default");

  const startedAt = new Date();

  // Stage 1: Initial discovery.
  console.log("\n[1/3] Running vendor discovery...\n");

  const discovery = await discoverProducts({
    query,
    searchProvider: recordingProvider,
    llmProvider: memoryLlm,
  });

  console.log("Discovery failed:", discovery.failed);
  console.log("Discovery search results:", discovery.results.length);
  console.log("Discovered vendors:", discovery.vendors.length);

  for (const vendor of discovery.vendors) {
    console.log(`- ${vendor.name}: ${vendor.reason}`);
  }

  // Stage 2: Vendor-specific research.
  console.log("\n[2/3] Running vendor research...\n");

  const researchStartedAt = Date.now();

  const vendorResearch = discovery.vendors.length > 0
    ? await researchVendors({
        vendors: discovery.vendors,
        intent: "GENERAL",
        searchProvider: recordingProvider,
      })
    : [];

  const researchDurationMs = Date.now() - researchStartedAt;

  for (const item of vendorResearch) {
    console.log(
      `${item.vendor.name}: ${item.results.length} results, ` +
      `${item.failedQueries.length} failed queries`
    );
    console.log(
      `  Likely vendor-owned: ${item.officialResults?.length ?? 0}`
    );
    console.log(
      `  Unverified: ${item.unverifiedResults?.length ?? 0}`
    );
  }

  // Stage 3: Extract observations from likely vendor-owned sources.
  // This deliberately avoids database persistence and Inngest.
  console.log("\n[3/3] Extracting observations...\n");

  const extractionStartedAt = Date.now();

  const extractionResults: Array<{
    vendorName: string;
    source: WebSearchResult;
    extraction: {
      observations: unknown[];
      rejectedCount: number;
      model: string;
    } | null;
    error: string | null;
  }> = [];

  const seenUrls = new Set<string>();

  for (const item of vendorResearch) {
    for (const source of item.results) {
      if (seenUrls.has(source.url)) continue;
      seenUrls.add(source.url);

      // Match the production processor's extraction eligibility.
      if (
        source.sourceKind !== "LIKELY_VENDOR_OWNED" ||
        !source.vendorName?.trim()
      ) {
        continue;
      }

      try {
        const extraction = await extractResearchObservations(
          {
            title: source.title,
            url: source.url,
            content: source.content,
            vendorName: source.vendorName,
            sourceKind: source.sourceKind,
          },
          memoryLlm
        );

        extractionResults.push({
          vendorName: item.vendor.name,
          source,
          extraction,
          error: null,
        });

        console.log(
          `  ${item.vendor.name} | ${source.title}: ` +
          `${extraction.observations.length} accepted, ` +
          `${extraction.rejectedCount} rejected (${extraction.model})`
        );
      } catch (error) {
        const message = error instanceof Error
          ? error.message
          : String(error);

        extractionResults.push({
          vendorName: item.vendor.name,
          source,
          extraction: null,
          error: message,
        });

        console.error(
          `  Extraction failed: ${source.url} — ${message}`
        );
      }
    }
  }

  const extractionDurationMs = Date.now() - extractionStartedAt;
  const completedAt = new Date();

  const allResearchResults = vendorResearch.flatMap(
    (item) => item.results
  );

  const acceptedObservationCount = extractionResults.reduce(
    (total, item) =>
      total + (item.extraction?.observations.length ?? 0),
    0
  );

  const rejectedObservationCount = extractionResults.reduce(
    (total, item) =>
      total + (item.extraction?.rejectedCount ?? 0),
    0
  );

  const extractionErrorCount = extractionResults.filter(
    (item) => item.error !== null
  ).length;

  const report = {
    benchmark: "CRM research and observation extraction",
    query,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalDurationMs: completedAt.getTime() - startedAt.getTime(),

    llmProvider: process.env.MEMORY_LLM_PROVIDER ??
      process.env.LLM_PROVIDER ??
      "ollama",
    llmModel: process.env.GROQ_MODEL ??
      process.env.OLLAMA_MODEL ??
      null,

    discovery: {
      failed: discovery.failed,
      vendors: discovery.vendors,
      resultCount: discovery.results.length,
      results: discovery.results,
      responseTime: discovery.responseTime,
    },

    vendorResearch: {
      durationMs: researchDurationMs,
      vendors: vendorResearch,
      totalResults: allResearchResults.length,
      likelyVendorOwnedCount: allResearchResults.filter(
        (source) => source.sourceKind === "LIKELY_VENDOR_OWNED"
      ).length,
      verifiedOfficialDomainCount: allResearchResults.filter(
        (source) => source.officialOwnershipVerified === true
      ).length,
      unverifiedCount: allResearchResults.filter(
        (source) => source.sourceKind === "UNVERIFIED"
      ).length,
      failedQueryCount: vendorResearch.reduce(
        (total, item) => total + item.failedQueries.length,
        0
      ),
    },

    extraction: {
      durationMs: extractionDurationMs,
      eligibleSourceCount: extractionResults.length,
      acceptedObservationCount,
      rejectedObservationCount,
      errorCount: extractionErrorCount,
      results: extractionResults,
    },

    searches: recordedSearches,
  };

  await mkdir("reports", { recursive: true });

  const filename = `crm-research-${startedAt
    .toISOString()
    .replace(/[:.]/g, "-")}.json`;

  const reportPath = `reports/${filename}`;

  await writeFile(
    reportPath,
    JSON.stringify(report, null, 2),
    "utf8"
  );

  console.log("\n========== BENCHMARK SUMMARY ==========");
  console.log("Discovered vendors:", discovery.vendors.length);
  console.log("Vendor research results:", allResearchResults.length);
  console.log(
    "Likely vendor-owned sources:",
    report.vendorResearch.likelyVendorOwnedCount
  );
  console.log(
    "Verified curated-domain sources:",
    report.vendorResearch.verifiedOfficialDomainCount
  );
  console.log("Sources sent to extraction:", extractionResults.length);
  console.log("Accepted observations:", acceptedObservationCount);
  console.log("Rejected observations:", rejectedObservationCount);
  console.log("Extraction errors:", extractionErrorCount);
  console.log("\nReport saved:", reportPath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
