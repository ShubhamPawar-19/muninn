
import assert from "node:assert/strict";
import test from "node:test";
import type { ResearchBrief } from "@/lib/research/brief/types";
import { MessageRole, MemoryType } from "@prisma/client";
import type { WebSearchProvider } from "@/lib/search/types";
import { prisma } from "@/lib/prisma";
import { persistMemories } from "@/lib/memory/persistence";
import { retrieveContext } from "./retrieve-context";
import type { WebSearchResult } from "@/lib/search/types";

async function createTestContext() {
  const user = await prisma.user.create({
    data: {},
  });

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Retrieval orchestration test",
    },
  });

  // Insert messages sequentially to avoid exhausting the small DB pool.
  const messages = [];

  messages.push(
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: "I decided to use PostgreSQL for database hosting.",
        createdAt: new Date("2026-11-24T10:00:00.000Z"),
      },
    })
  );

  messages.push(
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: MessageRole.ASSISTANT,
        content: "PostgreSQL is a reliable database option.",
        createdAt: new Date("2026-11-24T10:01:00.000Z"),
      },
    })
  );

  messages.push(
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: MessageRole.USER,
        content: "I am comparing Neon hosting prices.",
        createdAt: new Date("2026-11-24T10:02:00.000Z"),
      },
    })
  );

  await persistMemories({
    userId: user.id,
    sourceMessageId: messages[0].id,
    memories: [
      {
        type: MemoryType.DECISION,
        content: "The user decided to use PostgreSQL for database hosting.",
        sourceQuote: "I decided to use PostgreSQL for database hosting.",
        temporalText: "last Tuesday",
        occurredAt: new Date("2026-11-24T10:00:00.000Z").toISOString(),
        validFrom: null,
        validTo: null,
        confidence: 0.95,
      },
    ],
  });

  return { user, conversation, messages };
}

test("retrieves memories and conversation evidence for historical questions", async () => {
  const context = await createTestContext();

  try {
    const result = await retrieveContext({
      userId: context.user.id,
      query: "What did I ask about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    });

    assert.equal(result.evidence.understanding.intent, "HISTORICAL_RECALL");
    assert.ok(result.evidence.memories.length > 0);
    assert.ok(result.evidence.matchedMessages.length > 0);
    assert.ok(result.evidence.conversationContext.length > 0);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("restricts conversation results to the requested date", async () => {
  const context = await createTestContext();

  try {
    await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.USER,
        content: "I am comparing PostgreSQL hosting plans.",
        createdAt: new Date("2026-11-25T10:00:00.000Z"),
      },
    });

    const result = await retrieveContext({
      userId: context.user.id,
      query: "What did I ask about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    });

    assert.ok(
      result.evidence.matchedMessages.every(
        (message) =>
          message.createdAt >= new Date("2026-11-24T00:00:00.000Z") &&
          message.createdAt < new Date("2026-11-25T00:00:00.000Z")
      )
    );
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("does not retrieve another user's evidence", async () => {
  const context = await createTestContext();

  try {
    const result = await retrieveContext({
      userId: "nonexistent-user",
      query: "What did I ask about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    });

    assert.equal(result.evidence.memories.length, 0);
    assert.equal(result.evidence.matchedMessages.length, 0);
    assert.equal(result.evidence.conversationContext.length, 0);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("does not search memory or conversations for general questions", async () => {
  const result = await retrieveContext({
    userId: "nonexistent-user",
    query: "Explain something interesting.",
    referenceDate: new Date("2026-11-27T10:00:00.000Z"),
    timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
  });

  assert.equal(result.evidence.memories.length, 0);
  assert.equal(result.evidence.matchedMessages.length, 0);
  assert.equal(result.evidence.conversationContext.length, 0);
  assert.equal(result.metadata.memoryCount, 0);
  assert.equal(result.metadata.matchedMessageCount, 0);
});



test("discovers a release and performs targeted feature research", async () => {
  const searchCalls: string[] = [];

  const announcement: WebSearchResult = {
    title: "PostgreSQL: PostgreSQL 19 Released!",
    url: "https://www.postgresql.org/about/news/postgresql-19-released-3449",
    content:
      "The PostgreSQL Global Development Group announced PostgreSQL 19 Released on November 19, 2026.",
    score: 0.95,
    publishedDate: "2026-11-19",
  };

  const releaseNotes: WebSearchResult = {
    title: "PostgreSQL 19 Release Notes",
    url: "https://www.postgresql.org/docs/19/release-19.html",
    content: "PostgreSQL 19 includes new release features.",
    score: 0.92,
    publishedDate: null,
  };

  const fakeProvider: WebSearchProvider = {
    async search(input) {
      searchCalls.push(input.query);

      if (searchCalls.length === 1) {
        assert.equal(
          input.query,
          "PostgreSQL latest major release official announcement"
        );

        return {
          query: input.query,
          responseTime: 0.2,
          results: [announcement],
        };
      }

      assert.equal(
        input.query,
        "PostgreSQL 19 release notes features"
      );

      return {
        query: input.query,
        responseTime: 0.3,
        results: [
          announcement,
          releaseNotes,
        ],
      };
    },
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "What is the latest PostgreSQL version?",
      referenceDate: new Date("2026-11-28T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    { webSearchProvider: fakeProvider }
  );

  assert.equal(searchCalls.length, 2);
  assert.equal(result.evidence.webResults.length, 2);

  const urls = result.evidence.webResults.map(
    (item) => item.url
  );

  assert.ok(urls.includes(announcement.url));
  assert.ok(urls.includes(releaseNotes.url));

  assert.equal(
    result.metadata.webResultCount,
    2
  );
});


test("does not invoke web search for historical-only questions", async () => {
  let searchCalled = false;

  const fakeProvider: WebSearchProvider = {
    async search() {
      searchCalled = true;

      return {
        query: "",
        results: [],
        responseTime: null,
      };
    },
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "What did I ask you about PostgreSQL last Tuesday?",
      referenceDate: new Date("2026-11-28T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    { webSearchProvider: fakeProvider }
  );

  assert.equal(searchCalled, false);
  assert.equal(result.evidence.webResults.length, 0);
  assert.equal(result.metadata.webResultCount, 0);
});

test("does not invoke web search for personal updates", async () => {
  let searchCalls = 0;

  const fakeProvider: WebSearchProvider = {
    async search(input) {
      searchCalls++;

      return {
        query: input.query,
        results: [],
        responseTime: null,
      };
    },
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query:
        "I'm building a research assistant called Muninn. I prefer PostgreSQL for persistent storage.",
      referenceDate: new Date("2026-12-02T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    { webSearchProvider: fakeProvider }
  );

  assert.equal(searchCalls, 0);
  assert.equal(result.evidence.webSearchStatus, "NOT_REQUESTED");
  assert.equal(result.evidence.webResults.length, 0);
  assert.equal(result.metadata.webResultCount, 0);
});

test("preserves retrieval results when web search fails", async () => {
  const fakeProvider: WebSearchProvider = {
    async search() {
      throw new Error("Tavily request timed out");
    },
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "What is the latest PostgreSQL version?",
      referenceDate: new Date("2026-11-28T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    { webSearchProvider: fakeProvider }
  );

  assert.equal(result.evidence.webSearchStatus, "FAILED");
  assert.equal(result.evidence.webResults.length, 0);
  assert.equal(result.metadata.webResultCount, 0);
});


test("skips targeted research when no official release is discovered", async () => {
  let searchCalls = 0;

  const fakeProvider: WebSearchProvider = {
    async search(input) {
      searchCalls++;

      return {
        query: input.query,
        responseTime: 0.2,
        results: [
          {
            title: "PostgreSQL Documentation",
            url: "https://www.postgresql.org/docs/current/",
            content: "General PostgreSQL documentation.",
            score: 0.9,
            publishedDate: null,
          },
        ],
      };
    },
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "What is the latest PostgreSQL version?",
      referenceDate: new Date("2026-11-28T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    { webSearchProvider: fakeProvider }
  );

  assert.equal(searchCalls, 1);
  assert.equal(result.evidence.webResults.length, 1);
});


test("preserves first-stage evidence when targeted research fails", async () => {
  let searchCalls = 0;

  const announcement: WebSearchResult = {
    title: "PostgreSQL: PostgreSQL 19 Released!",
    url: "https://www.postgresql.org/about/news/postgresql-19-released-3449",
    content:
      "The PostgreSQL Global Development Group announced PostgreSQL 19 Released on November 19, 2026.",
    score: 0.95,
    publishedDate: "2026-11-19",
  };

  const fakeProvider: WebSearchProvider = {
    async search(input) {
      searchCalls++;

      if (searchCalls === 1) {
        return {
          query: input.query,
          responseTime: 0.2,
          results: [announcement],
        };
      }

      throw new Error("Targeted search timed out");
    },
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "What is the latest PostgreSQL version?",
      referenceDate: new Date("2026-11-28T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    { webSearchProvider: fakeProvider }
  );

  assert.equal(searchCalls, 2);
  assert.equal(result.evidence.webSearchStatus, "PARTIAL");
  assert.equal(result.evidence.webResults.length, 1);
  assert.equal(result.evidence.webResults[0].url, announcement.url);
  assert.equal(result.metadata.webResultCount, 1);
});

test("uses LLM candidate selection when keyword search finds no historical matches", async () => {
  const context = await createTestContext();

  try {
    await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.USER,
        content: "Our sales team needs a system to track prospects.",
        createdAt: new Date("2026-11-24T11:00:00.000Z"),
      },
    });

    await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.ASSISTANT,
        content: "HubSpot and Pipedrive could fit your requirements.",
        createdAt: new Date("2026-11-24T11:01:00.000Z"),
      },
    });

    let selectorCalled = false;

    const result = await retrieveContext(
      {
        userId: context.user.id,
        query: "What did I ask you earlier?",
        referenceDate: new Date("2026-11-27T10:00:00.000Z"),
        timeZone: "Asia/Kolkata",
        currentMessageId: "test-current-message",
      },
      {
        historicalCandidateSelector: async (_query, candidates) => {
          selectorCalled = true;

          const selected = candidates.filter(
            (candidate) =>
              candidate.conversationId === context.conversation.id
          );

          return {
            candidates: selected,
            rejectedIds: [],
            model: "test-selector",
          };
        },
      }
    );

    assert.equal(
      result.evidence.understanding.intent,
      "HISTORICAL_RECALL"
    );

    assert.equal(selectorCalled, true);

    assert.ok(
      result.evidence.matchedMessages.some(
        (message) =>
          message.content.includes("HubSpot") ||
          message.content.includes("track prospects")
      )
    );

    assert.ok(
      result.evidence.matchedMessages.every(
        (message) => message.id !== "test-current-message"
      )
    );

    assert.ok(result.evidence.conversationContext.length > 0);
  } finally {
    await prisma.user.delete({ where: { id: context.user.id } });
  }
});

test("uses candidate selection when keyword matches are weak", async () => {
  const context = await createTestContext();

  try {
    await prisma.message.create({
      data: {
        conversationId: context.conversation.id,
        role: MessageRole.USER,
        content: "Atlas was mentioned in an unrelated discussion.",
        createdAt: new Date("2026-11-24T11:00:00.000Z"),
      },
    });

    let selectorCalled = false;

    const result = await retrieveContext(
      {
        userId: context.user.id,
        query: "Which database and ORM did I choose for Atlas?",
        referenceDate: new Date("2026-11-27T10:00:00.000Z"),
        timeZone: "Asia/Kolkata",
        currentMessageId: "test-current-message",
      },
      {
        historicalCandidateSelector: async (_query, candidates) => {
          selectorCalled = true;

          return {
            candidates: candidates.filter(
              (candidate) =>
                candidate.conversationId === context.conversation.id
            ),
            rejectedIds: [],
            model: "test-selector",
          };
        },
      }
    );

    assert.equal(selectorCalled, true);

    assert.equal(
      result.evidence.understanding.intent,
      "HISTORICAL_RECALL"
    );

    assert.equal(
      result.evidence.understanding.requiredSources.web,
      false
    );

    assert.ok(result.evidence.matchedMessages.length > 0);

    assert.ok(
      result.evidence.matchedMessages.every(
        (message) => message.id !== "test-current-message"
      )
    );
  } finally {
    await prisma.user.delete({
      where: { id: context.user.id },
    });
  }
});


test("uses product discovery and vendor research for shortlist requests", async () => {
    const discoverySource: WebSearchResult = {
        title: "CRM platforms comparison",
        url: "https://example.com/crm-comparison",
        content: "HubSpot, Salesforce and Pipedrive are CRM platforms.",
        score: 0.9,
        publishedDate: null,
    };

    const pricingSource: WebSearchResult = {
        title: "HubSpot pricing",
        url: "https://www.hubspot.com/pricing",
        content: "HubSpot offers paid CRM plans.",
        score: 0.9,
        publishedDate: null,
    };

    let discovererCalled = false;
    let researcherCalled = false;

    const result = await retrieveContext(
        {
            userId: "nonexistent-user",
            query: "Research and shortlist 5 CRM tools for a 20-person sales team, including pricing.",
            referenceDate: new Date("2026-12-07T10:00:00.000Z"),
            timeZone: "Asia/Kolkata",
            currentMessageId: "test-current-message",
        },
        {
            webSearchProvider: {
                async search(input) {
                    throw new Error(
                        `Unexpected direct search: ${input.query}`
                    );
                },
            },

            productDiscoverer: async ({ query }) => {
                discovererCalled = true;

                assert.match(query, /shortlist 5 CRM tools/i);

                return {
                    vendors: [
                        { name: "HubSpot", reason: "Sales CRM" },
                        { name: "Salesforce", reason: "Sales CRM" },
                    ],
                    results: [discoverySource],
                    responseTime: 0.2,
                    failed: false,
                };
            },

            productResearcher: async (vendors) => {
                researcherCalled = true;

                assert.equal(vendors.length, 2);

                return [
                    {
                        vendor: vendors[0],
                        results: [pricingSource],
                        failedQueries: [],
                        responseTime: 0.3,
                    },
                    {
                        vendor: vendors[1],
                        results: [],
                        failedQueries: [],
                        responseTime: 0.3,
                    },
                ];
            },
        }
    );

    assert.equal(discovererCalled, true);
    assert.equal(researcherCalled, true);

    assert.equal(result.evidence.webSearchStatus, "PARTIAL");
    assert.equal(result.evidence.webResults.length, 2);
    assert.equal(result.metadata.webResultCount, 2);

    assert.ok(
        result.evidence.webResults.some(
            (item) => item.url === discoverySource.url
        )
    );

    assert.ok(
        result.evidence.webResults.some(
            (item) => item.url === pricingSource.url
        )
    );
});

test("uses product discovery for generic CRM research requests", async () => {
  let discoveryCalled = false;
  let researchCalled = false;

  const discoveredVendor = {
    name: "HubSpot CRM",
    reason: "CRM platform suitable for sales teams",
  };

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "Research CRM software",
      referenceDate: new Date("2026-12-13T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    {
      webSearchProvider: {
        async search(input) {
          return {
            query: input.query,
            responseTime: 0.1,
            results: [],
          };
        },
      },
      productDiscoverer: async () => {
        discoveryCalled = true;

        return {
          vendors: [discoveredVendor],
          results: [],
          responseTime: 0.1,
          failed: false,
        };
      },
      productResearcher: async (vendors) => {
        researchCalled = true;
        assert.deepEqual(vendors, [discoveredVendor]);

        return [
          {
            vendor: discoveredVendor,
            results: [],
            failedQueries: [],
            responseTime: 0.1,
          },
        ];
      },
    }
  );

  assert.equal(discoveryCalled, true);
  assert.equal(researchCalled, true);
  assert.equal(result.evidence.understanding.requiredSources.web, true);
});

test("passes all four CRM research dimensions and preserves same URL across dimensions", async () => {
  const discoverySource: WebSearchResult = {
    title: "CRM platforms",
    url: "https://example.com/crm-platforms",
    content: "HubSpot and Pipedrive are CRM platforms.",
    score: 0.9,
    publishedDate: null,
  };

  const sharedUrl = "https://www.hubspot.com/pricing";

  const pricingSource: WebSearchResult = {
    title: "HubSpot Pricing",
    url: sharedUrl,
    content: "HubSpot pricing plans and billing conditions.",
    score: 0.95,
    publishedDate: null,
    vendorName: "HubSpot",
    researchDimension: "PRICING",
  };

  const featuresSource: WebSearchResult = {
    title: "HubSpot Features",
    url: "https://www.hubspot.com/products",
    content: "HubSpot CRM features.",
    score: 0.9,
    publishedDate: null,
    vendorName: "HubSpot",
    researchDimension: "FEATURES",
  };

  const userLimitsSource: WebSearchResult = {
    title: "HubSpot User Limits",
    url: "https://example.com/hubspot/users",
    content: "HubSpot user and seat limits.",
    score: 0.9,
    publishedDate: null,
    vendorName: "HubSpot",
    researchDimension: "USER_LIMITS",
  };

  const restrictionsSource: WebSearchResult = {
    title: "HubSpot Restrictions",
    url: sharedUrl,
    content: "HubSpot plan restrictions and feature availability.",
    score: 0.9,
    publishedDate: null,
    vendorName: "HubSpot",
    researchDimension: "RESTRICTIONS",
  };

  let researcherCalled = false;

  const result = await retrieveContext(
    {
      userId: "nonexistent-user",
      query:
        "I'm evaluating CRM tools for a 20-person sales team. Research and compare three suitable CRM products, focusing on pricing and billing conditions, features, user limits, and important restrictions.",
      referenceDate: new Date("2026-12-09T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    {
      webSearchProvider: {
        async search(input) {
          throw new Error(
            `Unexpected direct search: ${input.query}`
          );
        },
      },

      productDiscoverer: async () => ({
        vendors: [
          { name: "HubSpot", reason: "Sales CRM" },
          { name: "Pipedrive", reason: "Sales CRM" },
        ],
        results: [discoverySource],
        responseTime: 0.2,
        failed: false,
      }),

      vendorResearcher: async ({ vendors, dimensions }) => {
        researcherCalled = true;

        assert.deepEqual(dimensions, [
          "PRICING",
          "FEATURES",
          "USER_LIMITS",
          "RESTRICTIONS",
        ]);

        assert.equal(vendors.length, 2);

        return [
          {
            vendor: vendors[0],
            results: [
              pricingSource,
              featuresSource,
              userLimitsSource,
            ],
            failedQueries: [],
            responseTime: 0.3,
          },
          {
            vendor: vendors[1],
            results: [restrictionsSource],
            failedQueries: [],
            responseTime: 0.3,
          },
        ];
      },
    }
  );

  assert.equal(researcherCalled, true);
  assert.equal(result.evidence.webSearchStatus, "SUCCESS");

  const sharedUrlResults = result.evidence.webResults.filter(
    (item) => item.url === sharedUrl
  );

  assert.equal(sharedUrlResults.length, 2);

  assert.deepEqual(
    new Set(
      sharedUrlResults.map((item) => item.researchDimension)
    ),
    new Set(["PRICING", "RESTRICTIONS"])
  );

  assert.ok(
    result.evidence.webResults.some(
      (item) => item.researchDimension === "FEATURES"
    )
  );

  assert.ok(
    result.evidence.webResults.some(
      (item) => item.researchDimension === "USER_LIMITS"
    )
  );
});

test("uses general web search for named-vendor comparisons", async () => {
  let searchCalled = false;
  let discoveryCalled = false;
  let vendorResearchCalled = false;

  const fakeProvider: WebSearchProvider = {
    async search(input) {
      searchCalled = true;

      return {
        query: input.query,
        responseTime: 0.1,
        results: [],
      };
    },
  };

  await retrieveContext(
    {
      userId: "nonexistent-user",
      query: "Compare HubSpot and Salesforce",
      referenceDate: new Date("2026-12-13T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      currentMessageId: "test-current-message",
    },
    {
      webSearchProvider: fakeProvider,
      productDiscoverer: async () => {
        discoveryCalled = true;

        return {
          vendors: [],
          results: [],
          responseTime: 0.1,
          failed: false,
        };
      },
      vendorResearcher: async () => {
        vendorResearchCalled = true;
        return [];
      },
    }
  );

  assert.equal(searchCalled, true);
  assert.equal(discoveryCalled, false);
  assert.equal(vendorResearchCalled, false);
});

test("passes the original research brief into vendor research", async () => {
    const query =
        "Research and compare three CRM products for a 20-person real estate sales team. Focus on WhatsApp integration, lead assignment, follow-up automation, pricing, and user limits.";

    let receivedBrief: ResearchBrief | undefined;

    // Use the same successful discovery and retrieval fixtures
    // as the existing product discovery integration tests.

    await retrieveContext(
        {
            userId: "nonexistent-user",
            query,
            referenceDate: new Date("2026-12-13T10:00:00.000Z"),
            timeZone: "Asia/Kolkata",
            currentMessageId: "test-current-message",
        },
        {
            // Reuse the existing successful webSearchProvider fixture.
            // Return a successful discovery result with at least one vendor.
            // Other required dependencies can use the existing test setup.

            vendorResearcher: async (input) => {
                receivedBrief = input.researchBrief;

                return [];
            },
        }
    );

    assert.ok(receivedBrief);
    assert.equal(receivedBrief.originalQuery, query);
    assert.equal(receivedBrief.category, "CRM");
    assert.equal(receivedBrief.requestedProductCount, 3);
    assert.equal(receivedBrief.teamSize, 20);

    assert.ok(
        receivedBrief.requirements.some((item) =>
            /WhatsApp integration/i.test(item)
        )
    );

    assert.ok(
        receivedBrief.requirements.some((item) =>
            /lead assignment/i.test(item)
        )
    );

    assert.ok(
        receivedBrief.requirements.some((item) =>
            /follow-up automation/i.test(item)
        )
    );

    assert.deepEqual(receivedBrief.researchDimensions, [
        "PRICING",
        "USER_LIMITS",
    ]);
});
