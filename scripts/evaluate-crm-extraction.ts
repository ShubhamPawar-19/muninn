
import { loadEnvConfig } from "@next/env";
import { MessageRole } from "@prisma/client";

loadEnvConfig(process.cwd());

async function main() {
  const { llm } = await import("@/lib/ai");

  const { extractHistoricalEntities } = await import(
    "@/lib/conversations/retrieval/historical-entities/extractor"
  );

  const { planHistoricalResearchQueries } = await import(
    "@/lib/conversations/retrieval/historical-entities/query-planner"
  );

  const messages = [
    {
      id: "crm-user-1",
      conversationId: "crm-benchmark",
      role: MessageRole.USER,
      content:
        "On Monday, November 30, 2026, we shortlisted HubSpot, Pipedrive, Salesforce, Zoho CRM, and Freshsales for our 20-person sales team. These are the historical benchmark prices: HubSpot $20 per user per month, Pipedrive $25 per user per month, Salesforce $80 per user per month, Zoho CRM $14 per user per month, and Freshsales $18 per user per month. These figures are synthetic test data.",
      createdAt: new Date("2026-11-30T10:00:00.000Z"),
    },
    {
      id: "crm-assistant-1",
      conversationId: "crm-benchmark",
      role: MessageRole.ASSISTANT,
      content:
        "We have five CRM candidates for the 20-person team: HubSpot, Pipedrive, Salesforce, Zoho CRM, and Freshsales. We should compare their pricing and capabilities before making a final decision.",
      createdAt: new Date("2026-11-30T10:02:00.000Z"),
    },
  ];

  console.log("Extracting historical CRM evidence...\n");

  const extraction = await extractHistoricalEntities(
    messages,
    llm
  );

  console.log("Model:", extraction.model);
  console.log("Entities extracted:", extraction.entities.length);
  console.log("Rejected entities:", extraction.rejectedCount);
  console.log(
    "Rejected observations:",
    extraction.rejectedObservationCount
  );

  for (const entity of extraction.entities) {
    console.log(`\n${entity.name}`);
    console.log("Source role:", entity.sourceRole);
    console.log(
      "Source date:",
      entity.sourceCreatedAt.toISOString()
    );

    for (const observation of entity.observations) {
      console.log("  Type:", observation.type);
      console.log("  Value:", observation.value);
      console.log("  Currency:", observation.currency);
      console.log("  Interval:", observation.billingInterval);
      console.log("  Quote:", observation.sourceQuote);
    }
  }

  const queries = planHistoricalResearchQueries(
    extraction.entities,
    "Has any of them changed pricing or shipped something big since?"
  );

  console.log("\nGenerated research queries:", queries.length);

  for (const query of queries) {
    console.log(
      `${query.entityName} | ${query.queryType} | ${query.query}`
    );
  }

  if (extraction.entities.length !== 5) {
    throw new Error(
      `Expected 5 CRM entities, got ${extraction.entities.length}`
    );
  }

  if (queries.length !== 10) {
    throw new Error(
      `Expected 10 research queries, got ${queries.length}`
    );
  }

  console.log("\nCRM extraction benchmark passed.");
}

main().catch((error) => {
  console.error("CRM benchmark failed:", error);
  process.exitCode = 1;
});
