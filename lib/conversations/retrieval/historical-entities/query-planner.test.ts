
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { ValidatedHistoricalEntity } from "./validators";
import { planHistoricalResearchQueries } from "./query-planner";

const entities: ValidatedHistoricalEntity[] = [
  {
    name: "HubSpot",
    sourceMessageId: "message-1",
    sourceQuote: "HubSpot costs $20 per month.",
    sourceRole: "ASSISTANT",
    sourceCreatedAt: new Date("2026-11-30T10:00:00.000Z"),
    observations: [],
  },
  {
    name: "Salesforce",
    sourceMessageId: "message-1",
    sourceQuote: "Salesforce costs $25 per month.",
    sourceRole: "ASSISTANT",
    sourceCreatedAt: new Date("2026-11-30T10:00:00.000Z"),
    observations: [],
  },
];

describe("planHistoricalResearchQueries", () => {
  it("creates one pricing query per entity", () => {
    const queries = planHistoricalResearchQueries(
      entities,
      "What are their current prices?"
    );

    assert.equal(queries.length, 2);
    assert.ok(queries.every((item) => item.queryType === "PRICING"));
    assert.match(queries[0].query, /HubSpot current pricing/);
    assert.match(queries[1].query, /Salesforce current pricing/);
  });

  it("creates one update query per entity", () => {
    const queries = planHistoricalResearchQueries(
      entities,
      "Have they shipped anything significant?"
    );

    assert.equal(queries.length, 2);
    assert.ok(queries.every((item) => item.queryType === "UPDATES"));
  });

  it("creates pricing and update queries for each entity", () => {
    const queries = planHistoricalResearchQueries(
      entities,
      "Have their pricing changed or have they shipped major updates?"
    );

    assert.equal(queries.length, 4);

    assert.equal(
      queries.filter((item) => item.queryType === "PRICING").length,
      2
    );

    assert.equal(
      queries.filter((item) => item.queryType === "UPDATES").length,
      2
    );
  });

  it("preserves historical source provenance", () => {
    const queries = planHistoricalResearchQueries(
      entities,
      "Compare their current pricing."
    );

    assert.equal(queries[0].sourceMessageId, "message-1");
    assert.equal(queries[0].sourceRole, "ASSISTANT");
    assert.equal(
      queries[0].sourceCreatedAt.toISOString(),
      "2026-11-30T10:00:00.000Z"
    );
  });

  it("returns no queries when no historical entities exist", () => {
    const queries = planHistoricalResearchQueries(
      [],
      "Compare their current pricing."
    );

    assert.equal(queries.length, 0);
  });
});
