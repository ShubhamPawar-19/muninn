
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
    { retrieveContext },
    { researchVendors },
    { extractResearchObservations },
    { memoryLlm },
  ] = await Promise.all([
    import("../lib/search/tavily"),
    import("../lib/retrieval/retrieve-context"),
    import("../lib/search/product-discovery"),
    import("../lib/research-observations/extractor"),
    import("../lib/ai"),
  ]);

  if (!process.env.TAVILY_API_KEY) {
    throw new Error("TAVILY_API_KEY is not configured in .env");
  }

  const query =
    "Research and compare three CRM products for a 20-person real estate sales team. Focus on WhatsApp integration, lead assignment, follow-up automation, pricing, and user limits.";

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

  type VendorResearchInput = Parameters<typeof researchVendors>[0];

  type CapturedVendorResearch = {
    dimensions: string[];
    requirements: string[];
    vendors: VendorResearchInput["vendors"];
    intent: VendorResearchInput["intent"];
  };

  let capturedVendorResearch: CapturedVendorResearch | null = null;

  function getCapturedVendorResearch(): CapturedVendorResearch | null {
    return capturedVendorResearch;
  }

  console.log("Muninn CRM research benchmark");
  console.log("--------------------------------");
  console.log("Query:", query);
  console.log("Memory LLM provider:", process.env.MEMORY_LLM_PROVIDER);
  console.log("Groq model:", process.env.GROQ_MODEL ?? "default");

  const startedAt = new Date();

  // Stage 1: Execute the actual production retrieval pipeline.
  // This includes query understanding, ResearchBrief construction,
  // product discovery, dimension selection, and vendor research.
  console.log("\n[1/3] Running production research pipeline...\n");

  const retrievalStartedAt = Date.now();

  const retrieval = await retrieveContext(
    {
      userId: "muninn-research-benchmark",
      query,
      referenceDate: startedAt,
      timeZone: "Asia/Kolkata",
      currentMessageId: "muninn-research-benchmark-current",
    },
    {
      webSearchProvider: recordingProvider,

      // Capture the actual dimensions selected by production code,
      // then delegate to the real vendor research implementation.
      vendorResearcher: async (input) => {
        capturedVendorResearch = {
          dimensions: [...(input.dimensions ?? [])],
          requirements: [...(input.researchBrief?.requirements ?? [])],
          vendors: [...input.vendors],
          intent: input.intent,
        };

        return researchVendors(input);
      },
    }
  );

  // Snapshot callback output for TypeScript control-flow analysis.
  const vendorResearchCapture = getCapturedVendorResearch();

  const retrievalDurationMs = Date.now() - retrievalStartedAt;

  const allResearchResults = retrieval.evidence.webResults;

  const discoveredVendors = vendorResearchCapture?.vendors ?? [];

  const vendorOwnedSources = allResearchResults.filter(
    (source) => source.sourceKind === "LIKELY_VENDOR_OWNED"
  );

  console.log("Web search status:", retrieval.evidence.webSearchStatus);
  console.log("Web results:", allResearchResults.length);
  console.log("Discovered vendors:", discoveredVendors.length);

  for (const vendor of discoveredVendors) {
    console.log(`- ${vendor.name}: ${vendor.reason}`);
  }

  console.log("\nEffective research dimensions:");
  for (const dimension of vendorResearchCapture?.dimensions ?? []) {
    console.log(`- ${dimension}`);
  }

  console.log("\nPreserved research requirements:");
  for (const requirement of vendorResearchCapture?.requirements ?? []) {
    console.log(`- ${requirement}`);
  }

  // Stage 2: Validate that production routing preserved
  // explicit feature requirements and selected FEATURES research.
  console.log("\n[2/3] Validating research routing...\n");

  const expectedDimensions = [
    "PRICING",
    "USER_LIMITS",
    "FEATURES",
  ];

  const actualDimensions = vendorResearchCapture?.dimensions ?? [];

  const missingDimensions = expectedDimensions.filter(
    (dimension) => !actualDimensions.includes(dimension)
  );

  const expectedRequirements = [
    "WhatsApp integration",
    "lead assignment",
    "follow-up automation",
  ];

  const actualRequirements = (
    vendorResearchCapture?.requirements ?? []
  ).map((requirement) => requirement.toLowerCase());

  const missingRequirements = expectedRequirements.filter(
    (requirement) =>
      !actualRequirements.some((actual) =>
        actual.includes(requirement.toLowerCase())
      )
  );

  // Check actual search inputs, not just the final response.
  const featureSearches = recordedSearches.filter((search) => {
    const searchQuery = search.input.query.toLowerCase();

    return (
      searchQuery.includes("whatsapp") ||
      searchQuery.includes("lead assignment") ||
      searchQuery.includes("follow-up automation")
    );
  });

  const routingChecks = {
    vendorResearchExecuted: vendorResearchCapture !== null,
    vendorsDiscovered: discoveredVendors.length,
    allExpectedDimensionsPresent: missingDimensions.length === 0,
    missingDimensions,
    allExpectedRequirementsPreserved:
      missingRequirements.length === 0,
    missingRequirements,
    featureSearchesExecuted: featureSearches.length > 0,
    featureSearchCount: featureSearches.length,
    webSearchStatus: retrieval.evidence.webSearchStatus,
  };

  console.log(JSON.stringify(routingChecks, null, 2));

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

  for (const source of vendorOwnedSources) {
    if (seenUrls.has(source.url)) continue;
    seenUrls.add(source.url);

    if (!source.vendorName?.trim()) {
      continue;
    }

    try {
      const extraction = await extractResearchObservations(
        {
          title: source.title,
          url: source.url,
          content: source.content,
          vendorName: source.vendorName,
          sourceKind: source.sourceKind!,
        },
        memoryLlm
      );

      extractionResults.push({
        vendorName: source.vendorName,
        source,
        extraction,
        error: null,
      });

      console.log(
        `  ${source.vendorName} | ${source.title}: ` +
        `${extraction.observations.length} accepted, ` +
        `${extraction.rejectedCount} rejected (${extraction.model})`
      );
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : String(error);

      extractionResults.push({
        vendorName: source.vendorName,
        source,
        extraction: null,
        error: message,
      });

      console.error(
        `  Extraction failed: ${source.url} — ${message}`
      );
    }
  }

  const extractionDurationMs = Date.now() - extractionStartedAt;
  const completedAt = new Date();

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

  const verifiedOfficialDomainCount = allResearchResults.filter(
    (source) => source.officialOwnershipVerified === true
  ).length;

  const unverifiedCount = allResearchResults.filter(
    (source) => source.sourceKind === "UNVERIFIED"
  ).length;

  const benchmarkPassed =
    routingChecks.vendorResearchExecuted &&
    routingChecks.allExpectedDimensionsPresent &&
    routingChecks.allExpectedRequirementsPreserved &&
    routingChecks.featureSearchesExecuted;

  const report = {
    benchmark: "CRM production research routing and observation extraction",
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

    productionRetrieval: {
      durationMs: retrievalDurationMs,
      webSearchStatus: retrieval.evidence.webSearchStatus,
      metadata: retrieval.metadata,
      understanding: retrieval.evidence.understanding,
    },

    discovery: {
      vendors: discoveredVendors,
      resultCount: allResearchResults.filter(
        (source) =>
          source.researchDimension === null ||
          source.researchDimension === undefined
      ).length,
    },

    routing: {
      intent: vendorResearchCapture?.intent ?? null,
      effectiveDimensions: actualDimensions,
      requirements: vendorResearchCapture?.requirements ?? [],
      expectedDimensions,
      missingDimensions,
      expectedRequirements,
      missingRequirements,
      featureSearches,
      checks: routingChecks,
      passed: benchmarkPassed,
    },

    vendorResearch: {
      vendors: discoveredVendors,
      totalResults: allResearchResults.length,
      likelyVendorOwnedCount: vendorOwnedSources.length,
      verifiedOfficialDomainCount,
      unverifiedCount,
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
    benchmarkPassed,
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
  console.log("Discovered vendors:", discoveredVendors.length);
  console.log("Vendor research results:", allResearchResults.length);
  console.log("Likely vendor-owned sources:", vendorOwnedSources.length);
  console.log("Verified curated-domain sources:", verifiedOfficialDomainCount);
  console.log("Unverified sources:", unverifiedCount);
  console.log("Sources sent to extraction:", extractionResults.length);
  console.log("Accepted observations:", acceptedObservationCount);
  console.log("Rejected observations:", rejectedObservationCount);
  console.log("Extraction errors:", extractionErrorCount);
  console.log("Routing benchmark:", benchmarkPassed ? "PASSED" : "FAILED");
  console.log("\nReport saved:", reportPath);

  if (!benchmarkPassed) {
    throw new Error(
      "CRM research routing benchmark failed. Inspect the routing section in the report."
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
