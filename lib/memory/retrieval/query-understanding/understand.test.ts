
import assert from "node:assert/strict";
import test from "node:test";

import { understandQuery } from "./understand";

const OPTIONS = {
  referenceDate: new Date("2026-11-27T10:00:00.000Z"),
  timeZone: "Asia/Kolkata",
};

test("classifies historical recall questions", () => {
  const result = understandQuery(
    "What did I ask you about PostgreSQL last Tuesday?",
    OPTIONS
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.ok(result.searchTerms.includes("postgresql"));
  assert.ok(!result.searchTerms.includes("tuesday"));

  assert.deepEqual(result.temporalConstraint, {
    startDate: "2026-11-24",
    endDate: "2026-11-25",
    originalExpression: "last tuesday",
  });
});

test("extracts entities from a query without question words", () => {
  const result = understandQuery(
    "What did I ask about PostgreSQL hosting?",
    OPTIONS
  );

  assert.ok(!result.entities.includes("What"));
  assert.ok(result.entities.includes("PostgreSQL"));
  assert.ok(result.searchTerms.includes("postgresql"));
  assert.ok(result.searchTerms.includes("hosting"));
});

test("classifies fact lookup questions", () => {
  const result = understandQuery(
    "What is the pricing of Neon?",
    OPTIONS
  );

  assert.equal(result.intent, "FACT_LOOKUP");
  assert.ok(result.searchTerms.includes("pricing"));
});

test("returns null temporal constraint when no date is present", () => {
  const result = understandQuery(
    "What did I decide about database hosting?",
    OPTIONS
  );

  assert.equal(result.temporalConstraint, null);
  assert.equal(result.intent, "HISTORICAL_RECALL");
});

test("rejects an empty query", () => {
  assert.throws(
    () => understandQuery("   ", OPTIONS),
    /A query is required/
  );
});


test("requires conversation history and web research for mixed questions", () => {
  const result = understandQuery(
    "On Monday we shortlisted 5 CRM tools for a 20-person sales team. Has any of them changed pricing or shipped something big since?",
    {
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.web, true);
  assert.equal(result.requiredSources.memories, true);
});

test("does not require web research for pure historical recall", () => {
  const result = understandQuery(
    "What did I ask you about PostgreSQL last Tuesday?",
    {
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.web, false);
});

test("requires web research for current factual questions", () => {
  const result = understandQuery(
    "What is the latest PostgreSQL version?",
    {
      referenceDate: new Date("2026-11-27T10:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.requiredSources.web, true);
});


test("does not retrieve personal memories for current technical research", () => {
  const result = understandQuery(
    "What is the latest PostgreSQL version?",
    OPTIONS
  );

  assert.equal(result.requiredSources.memories, false);
  assert.equal(result.requiredSources.conversations, false);
  assert.equal(result.requiredSources.web, true);
});

test("does not retrieve personal memories for temporal external research", () => {
  const result = understandQuery(
    "What changed in PostgreSQL last Tuesday?",
    OPTIONS
  );

  assert.equal(result.requiredSources.memories, false);
  assert.equal(result.requiredSources.conversations, false);
  assert.equal(result.requiredSources.web, true);
});

test("retrieves personal memories for questions about user goals", () => {
  const result = understandQuery(
    "What are my current goals?",
    OPTIONS
  );

  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.conversations, false);
  assert.equal(result.requiredSources.web, false);
});

test("retrieves all relevant sources for historical decisions with current updates", () => {
  const result = understandQuery(
    "What did I decide about PostgreSQL hosting, and has its pricing changed since then?",
    OPTIONS
  );

  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.web, true);
});

test("classifies historical recommendation questions correctly", () => {
  const result = understandQuery(
    "What did you recommend about PostgreSQL on November 26, 2026?",
    OPTIONS
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.web, false);
});

test("classifies historical user decisions correctly", () => {
  const result = understandQuery(
    "What did I decide about PostgreSQL on November 26, 2026?",
    OPTIONS
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.web, false);
});

test("classifies historical user statements correctly", () => {
  const result = understandQuery(
    "What did I say about PostgreSQL on November 28, 2026?",
    OPTIONS
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.web, false);
});

test("does not retrieve sources for personal updates", () => {
  const result = understandQuery(
    "I'm building a research assistant called Muninn. I want to launch it by January 15, 2027. I prefer PostgreSQL for persistent storage.",
    OPTIONS
  );

  assert.equal(result.requiredSources.memories, false);
  assert.equal(result.requiredSources.conversations, false);
  assert.equal(result.requiredSources.web, false);
});

test("does not retrieve sources for simple personal preferences", () => {
  const result = understandQuery(
    "I prefer using TypeScript for backend development.",
    OPTIONS
  );

  assert.equal(result.requiredSources.memories, false);
  assert.equal(result.requiredSources.conversations, false);
  assert.equal(result.requiredSources.web, false);
});

test("requires web research for product launch status", () => {
  const result = understandQuery(
    "Has the product launched?",
    OPTIONS
  );

  assert.equal(result.requiredSources.web, true);
});

test("retrieves historical recommendations and current pricing evidence", () => {
  const result = understandQuery(
    "Which products did you give me, and what are their current prices? Compare them with the previous prices.",
    OPTIONS
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.web, true);
});

test("recognizes previously chosen technologies as historical recall", () => {
  const result = understandQuery(
    "Which database and ORM did I choose for Atlas?",
    {
      referenceDate: new Date("2026-12-04T00:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.web, false);
});

test("recognizes rejected technology decisions as historical recall", () => {
  const result = understandQuery(
    "Why did I reject MongoDB?",
    {
      referenceDate: new Date("2026-12-04T00:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.web, false);
});

test("recognizes questions about the user's project stack", () => {
  const result = understandQuery(
    "What frontend framework am I using for Atlas?",
    {
      referenceDate: new Date("2026-12-04T00:00:00.000Z"),
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.intent, "HISTORICAL_RECALL");
  assert.equal(result.requiredSources.memories, true);
  assert.equal(result.requiredSources.conversations, true);
  assert.equal(result.requiredSources.web, false);
});

test("removes bare weekdays from search terms", () => {
  const result = understandQuery(
    "On Monday we shortlisted CRM tools. Has pricing changed?",
    OPTIONS
  );

  assert.ok(!result.searchTerms.includes("monday"));
  assert.ok(result.searchTerms.includes("crm"));
  assert.ok(result.searchTerms.includes("pricing"));

  assert.deepEqual(result.temporalConstraint, {
    startDate: "2026-11-23",
    endDate: "2026-11-24",
    originalExpression: "monday",
  });
});

test("does not extract temporal phrases or question words as entities", () => {
  const result = understandQuery(
    "On Monday we shortlisted CRM tools. Has any of them changed pricing?",
    OPTIONS
  );

  assert.ok(!result.entities.includes("On Monday"));
  assert.ok(!result.entities.includes("On"));
  assert.ok(!result.entities.includes("Has"));
});

test("preserves named technical entities after temporal cleanup", () => {
  const result = understandQuery(
    "What did I ask about PostgreSQL last Tuesday?",
    OPTIONS
  );

  assert.ok(result.entities.includes("PostgreSQL"));
  assert.ok(!result.entities.includes("Tuesday"));
});