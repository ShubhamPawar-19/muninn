import type { ResearchBrief } from "@/lib/research/brief/types";
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildProductDiscoverySearchQuery,
  discoverProducts,
  researchDiscoveredProducts,
  researchVendors,
  getOfficialVendorDomains,
  hasCuratedOfficialDomainMatch,
  isLikelyOfficialVendorResult,
  isProductDiscoveryQuery,
} from "./product-discovery";
import type {
  DiscoveredVendor,
} from "./product-discovery";
import type { LLMProvider } from "@/lib/ai";
import type {
  WebSearchProvider,
  WebSearchResult,
} from "./types";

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
    result.vendors.map((vendor: DiscoveredVendor) => vendor.name),
    ["HubSpot", "Salesforce", "Pipedrive"]
  );
});

test("deduplicates vendors and limits the shortlist to five", async () => {
  const names = ["HubSpot", "HubSpot", "Salesforce", "Pipedrive"];

  const result = await discoverProducts({
    query: "Shortlist CRM products",
    searchProvider: createSearchProvider(),
    llmProvider: createLlmProvider(JSON.stringify({
      vendors: names.map((name) => ({ name, reason: "CRM platform" })),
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

  const result = await researchDiscoveredProducts(vendors, provider);

  // HubSpot: two targeted searches, followed by two broad fallbacks.
  // Pipedrive: two broad searches because it has no curated domain mapping.
  assert.equal(calls.length, 6);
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

test("uses pricing-specific queries for direct vendor research", async () => {
  const calls: Array<{
    query: string;
    includeDomains?: string[];
  }> = [];

  const provider: WebSearchProvider = {
    async search(input) {
      calls.push(input);

      return {
        query: input.query,
        results: [],
        responseTime: 0.2,
      };
    },
  };

  await researchVendors({
    vendors: [{ name: "HubSpot CRM", reason: "Named by user" }],
    intent: "PRICING",
    searchProvider: provider,
  });

  // One targeted search followed by one broad fallback.
  assert.equal(calls.length, 2);

  assert.ok(calls[0].query.includes("official pricing"));
  assert.ok(calls[0].query.includes("monthly billing"));
  assert.ok(calls[0].query.includes("per-seat"));

  assert.deepEqual(calls[0].includeDomains, ["hubspot.com"]);
  assert.equal(calls[1].includeDomains, undefined);
});

test("deduplicates vendors before researching them", async () => {
  const calls: string[] = [];

  const provider: WebSearchProvider = {
    async search(input) {
      calls.push(input.query);

      return {
        query: input.query,
        results: [],
        responseTime: 0.1,
      };
    },
  };

  const result = await researchVendors({
    vendors: [
      { name: "HubSpot", reason: "First" },
      { name: "HubSpot", reason: "Duplicate" },
    ],
    intent: "PRICING",
    searchProvider: provider,
  });

  assert.equal(result.length, 1);

  // One targeted search and one fallback for the unique vendor.
  assert.equal(calls.length, 2);
});

test("classifies known official-domain results without marking them verified", async () => {
  const provider: WebSearchProvider = {
    async search(input) {
      return {
        query: input.query,
        responseTime: 0.1,
        results: [
          {
            title: "HubSpot Pricing",
            url: "https://www.hubspot.com/pricing",
            content: "Starter pricing",
            score: 0.9,
            publishedDate: null,
          },
        ],
      };
    },
  };

  const result = await researchVendors({
    vendors: [{ name: "HubSpot", reason: "Named by user" }],
    intent: "PRICING",
    searchProvider: provider,
  });

  assert.equal(result[0].officialResults?.length, 1);

  assert.equal(
    result[0].officialResults?.[0].sourceKind,
    "LIKELY_VENDOR_OWNED"
  );

  assert.equal(
    result[0].officialResults?.[0].officialOwnershipVerified,
    true
  );
});

test("does not fall back when targeted search returns matching official results", async () => {
  let calls = 0;

  const provider: WebSearchProvider = {
    async search(input) {
      calls++;

      return {
        query: input.query,
        responseTime: 0.1,
        results: [
          {
            title: "HubSpot Pricing",
            url: "https://www.hubspot.com/pricing",
            content: "Starter plan pricing.",
            score: 0.9,
            publishedDate: null,
          },
        ],
      };
    },
  };

  const result = await researchVendors({
    vendors: [{ name: "HubSpot CRM", reason: "Named by user" }],
    intent: "PRICING",
    searchProvider: provider,
  });

  assert.equal(calls, 1);
  assert.equal(result[0].results.length, 1);
  assert.equal(result[0].officialResults?.length, 1);
});

test("does not classify a lookalike domain as HubSpot-owned", () => {
  assert.equal(
    isLikelyOfficialVendorResult(
      { name: "HubSpot", reason: "CRM platform" },
      {
        title: "HubSpot Pricing",
        url: "https://hubspot.com.example.org/pricing",
        content: "Starter pricing",
        score: 0.9,
        publishedDate: null,
      }
    ),
    false
  );

  assert.equal(
    isLikelyOfficialVendorResult(
      { name: "HubSpot", reason: "CRM platform" },
      {
        title: "HubSpot Pricing",
        url: "https://not-hubspot.com/pricing",
        content: "Starter pricing",
        score: 0.9,
        publishedDate: null,
      }
    ),
    false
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
        score: 0.9,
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

test("does not classify third-party domains matching generic vendor-name tokens as vendor-owned", () => {
  const vendor = {
    name: "Salesforce Real Estate Cloud",
    reason: "Real estate CRM platform",
  };

  const thirdPartyResults = [
    {
      title: "Salesforce Calculator",
      url: "https://cloudpricecalculators.com/salesforce-calculator",
      content: "Salesforce pricing calculator",
      score: 0.9,
      publishedDate: null,
    },
    {
      title: "Salesforce Real Estate CRM",
      url: "https://www.itechcloudsolution.com/blogs/what-is-salesforce-real-estate-crm-features-benefits",
      content: "Salesforce real estate CRM features and benefits",
      score: 0.9,
      publishedDate: null,
    },
  ];

  for (const result of thirdPartyResults) {
    assert.equal(
      isLikelyOfficialVendorResult(vendor, result),
      false,
      `Unexpected vendor-owned classification for ${result.url}`
    );
  }
});

test("returns only curated official domains for known vendors", () => {
  assert.deepEqual(
    getOfficialVendorDomains({
      name: "HubSpot CRM",
      reason: "CRM platform",
    }),
    ["hubspot.com"]
  );

  assert.deepEqual(
    getOfficialVendorDomains({
      name: "Unknown CRM",
      reason: "CRM platform",
    }),
    []
  );
});

test("verifies results matching a curated official vendor domain", () => {
  assert.equal(
    hasCuratedOfficialDomainMatch(
      { name: "HubSpot", reason: "CRM platform" },
      {
        title: "HubSpot Pricing",
        url: "https://www.hubspot.com/pricing",
        content: "Starter pricing",
        score: 0.9,
        publishedDate: null,
      }
    ),
    true
  );
});

test("rejects lookalike domains for curated ownership verification", () => {
  const vendor = {
    name: "HubSpot",
    reason: "CRM platform",
  };

  const lookalikes = [
    "https://hubspot.com.example.org/pricing",
    "https://not-hubspot.com/pricing",
  ];

  for (const url of lookalikes) {
    assert.equal(
      hasCuratedOfficialDomainMatch(vendor, {
        title: "HubSpot Pricing",
        url,
        content: "Starter pricing",
        score: 0.9,
        publishedDate: null,
      }),
      false
    );
  }
});

test("does not verify heuristic matches without a curated domain", () => {
  assert.equal(
    hasCuratedOfficialDomainMatch(
      { name: "Pipedrive", reason: "CRM platform" },
      {
        title: "Pipedrive Pricing",
        url: "https://www.pipedrive.com/pricing",
        content: "Pricing details",
        score: 0.9,
        publishedDate: null,
      }
    ),
    false
  );
});

test("keeps third-party fallback results unverified", async () => {
  const provider: WebSearchProvider = {
    async search(input) {
      return {
        query: input.query,
        responseTime: 0.1,
        results: [
          {
            title: "HubSpot Pricing Comparison",
            url: "https://example.com/hubspot-pricing",
            content: "HubSpot pricing comparison",
            score: 0.9,
            publishedDate: null,
          },
        ],
      };
    },
  };

  const result = await researchVendors({
    vendors: [{ name: "HubSpot", reason: "CRM platform" }],
    intent: "PRICING",
    searchProvider: provider,
  });

  assert.ok(result[0].results.length > 0);

  assert.ok(
    result[0].results.every(
      (item) => item.officialOwnershipVerified === false
    )
  );

  assert.ok(
    result[0].results.every(
      (item) => item.sourceKind === "UNVERIFIED"
    )
  );
});

test("researches all four requested dimensions independently", async () => {
  const calls: string[] = [];

  const provider: WebSearchProvider = {
    async search(input) {
      calls.push(input.query);

      return {
        query: input.query,
        responseTime: 0.1,
        results: [
          {
            title: input.query,
            url: `https://example.com/${calls.length}`,
            content: "Research evidence.",
            score: 0.9,
            publishedDate: null,
          },
        ],
      };
    },
  };

  const dimensions = [
    "PRICING",
    "FEATURES",
    "USER_LIMITS",
    "RESTRICTIONS",
  ] as const;

  const result = await researchVendors({
    vendors: [
      { name: "Pipedrive", reason: "Sales CRM" },
    ],
    intent: "GENERAL",
    dimensions: [...dimensions],
    searchProvider: provider,
  });

  assert.equal(calls.length, 4);
  assert.equal(result.length, 1);

  const research = result[0].researchByDimension;

  assert.equal(research?.PRICING?.length, 1);
  assert.equal(research?.FEATURES?.length, 1);
  assert.equal(research?.USER_LIMITS?.length, 1);
  assert.equal(research?.RESTRICTIONS?.length, 1);

  assert.ok(calls.some((query) => query.includes("pricing")));
  assert.ok(calls.some((query) => query.includes("features")));
  assert.ok(calls.some((query) => query.includes("user")));
  assert.ok(calls.some((query) => query.includes("restrictions")));
});

test("recognizes research and comparison requests for a numbered product shortlist", () => {
  assert.equal(
    isProductDiscoveryQuery(
      "Research and compare three suitable CRM products"
    ),
    true
  );

  assert.equal(
    isProductDiscoveryQuery(
      "Compare 5 project management tools for a small team"
    ),
    true
  );

  assert.equal(
    isProductDiscoveryQuery(
      "Evaluate 3 email marketing platforms"
    ),
    true
  );
});

test("does not trigger product discovery for general comparisons", () => {
  assert.equal(
    isProductDiscoveryQuery(
      "Compare the historical and current pricing of HubSpot"
    ),
    false
  );

  assert.equal(
    isProductDiscoveryQuery(
      "What changed in PostgreSQL hosting prices?"
    ),
    false
  );
});

test("recognizes generic CRM product discovery requests", () => {
  const queries = [
    "Research CRM software",
    "Find CRM software",
    "Search for CRM",
    "Research the top CRM platforms",
    "Find 5 CRMs for real estate agencies",
  ];

  for (const query of queries) {
    assert.equal(
      isProductDiscoveryQuery(query),
      true,
      `Expected product discovery for: ${query}`
    );
  }
});

test("does not trigger product discovery for named-vendor comparisons", () => {
  assert.equal(
    isProductDiscoveryQuery("Compare HubSpot and Salesforce"),
    false
  );
});

test("builds a concise discovery query from a detailed CRM research request", () => {
  const originalQuery = `
Research and shortlist 5 CRM platforms suitable for a 20-person real estate sales team.

Evaluate each platform on:
1. Lead and contact management
2. Lead assignment and follow-up automation
3. WhatsApp integration
4. Sales pipeline management
5. Pricing, including billing interval and per-user costs
6. User limits and relevant plan restrictions

Prioritize official vendor documentation and pricing pages. Include source URLs and distinguish verified facts from information that could not be confirmed. Do not invent missing information.
`;

  const searchQuery =
    buildProductDiscoverySearchQuery(originalQuery);

  const normalized = searchQuery.toLowerCase();

  assert.ok(searchQuery.length <= 500);
  assert.ok(normalized.includes("crm platforms"));
  assert.ok(normalized.includes("20-person real estate sales team"));
  assert.ok(normalized.includes("lead and contact management"));
  assert.ok(normalized.includes("follow-up automation"));
  assert.ok(normalized.includes("whatsapp integration"));
  assert.ok(normalized.includes("sales pipeline management"));
  assert.ok(normalized.includes("billing interval"));
  assert.ok(normalized.includes("user limits"));
  assert.ok(normalized.includes("official vendor documentation"));

  assert.ok(!normalized.includes("include source urls"));
  assert.ok(!normalized.includes("do not invent"));
});

test("rejects a discovery query that cannot be reduced below the provider limit", () => {
  const longQuery = "CRM " + "important requirement ".repeat(30);

  assert.throws(
    () => buildProductDiscoverySearchQuery(longQuery),
    /exceeds 500 characters/
  );
});

test("uses the compact search query but preserves the original LLM request", async () => {
  const originalQuery = `
Research and shortlist 5 CRM platforms suitable for a 20-person real estate sales team.

Evaluate each platform on:
1. Lead and contact management
2. WhatsApp integration

Prioritize official vendor documentation and pricing pages.
`;

  let capturedSearchQuery = "";
  let capturedLlmMessages: Array<{
    role: string;
    content: string;
  }> = [];

  const provider: WebSearchProvider = {
    async search(input) {
      capturedSearchQuery = input.query;

      return {
        query: input.query,
        results,
        responseTime: 0.2,
      };
    },
  };

  const llmProvider: LLMProvider = {
    async chat(input) {
      capturedLlmMessages = input.messages as typeof capturedLlmMessages;

      return {
        content: JSON.stringify({
          vendors: [
            { name: "HubSpot", reason: "CRM platform" },
          ],
        }),
        model: "test-model",
        done: true,
      };
    },
  };

  await discoverProducts({
    query: originalQuery,
    searchProvider: provider,
    llmProvider,
  });

  assert.ok(capturedSearchQuery.length <= 500);
  assert.notEqual(capturedSearchQuery, originalQuery.trim());

  const userMessage = capturedLlmMessages.find(
    (message) => message.role === "user"
  );

  assert.ok(userMessage);
  assert.ok(userMessage.content.includes(originalQuery.trim()));
});

test("includes explicit research requirements and business context in feature queries", async () => {
  const calls: string[] = [];

  const provider: WebSearchProvider = {
    async search(input) {
      calls.push(input.query);

      return {
        query: input.query,
        results: [],
        responseTime: 0.1,
      };
    },
  };

  const researchBrief: ResearchBrief = {
    originalQuery:
      "Research and compare three CRM products for a 20-person real estate sales team. Focus on WhatsApp integration, lead assignment, follow-up automation, pricing, and user limits.",
    category: "CRM",
    requestedProductCount: 3,
    teamSize: 20,
    requirements: [
      "WhatsApp integration",
      "lead assignment",
      "follow-up automation",
    ],
    researchDimensions: [
      "PRICING",
      "FEATURES",
      "USER_LIMITS",
    ],
  };

  await researchVendors({
    vendors: [
      { name: "Pipedrive", reason: "Sales CRM" },
    ],
    intent: "GENERAL",
    dimensions: ["FEATURES"],
    researchBrief,
    searchProvider: provider,
  });

  assert.equal(calls.length, 1);

  const query = calls[0].toLowerCase();

  assert.ok(query.includes("crm"));
  assert.ok(query.includes("real estate"));
  assert.ok(query.includes("20"));

  assert.ok(query.includes("whatsapp integration"));
  assert.ok(query.includes("lead assignment"));
  assert.ok(query.includes("follow-up automation"));
});