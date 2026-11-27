
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseTemporalConstraint } from "./temporal";

const options = {
  referenceDate: new Date("2026-11-27T12:00:00.000Z"),
  timeZone: "Asia/Kolkata",
};

describe("parseTemporalConstraint", () => {
  it("resolves today", () => {
    assert.deepEqual(
      parseTemporalConstraint("What happened today?", options),
      {
        startDate: "2026-11-27",
        endDate: "2026-11-28",
        originalExpression: "today",
      }
    );
  });

  it("resolves yesterday", () => {
    assert.deepEqual(
      parseTemporalConstraint("What happened yesterday?", options),
      {
        startDate: "2026-11-26",
        endDate: "2026-11-27",
        originalExpression: "yesterday",
      }
    );
  });

  it("resolves last Tuesday", () => {
    assert.deepEqual(
      parseTemporalConstraint("What did I ask last Tuesday?", options),
      {
        startDate: "2026-11-24",
        endDate: "2026-11-25",
        originalExpression: "last tuesday",
      }
    );
  });

  it("resolves last week as Monday through Sunday", () => {
    assert.deepEqual(
      parseTemporalConstraint("What happened last week?", options),
      {
        startDate: "2026-11-16",
        endDate: "2026-11-23",
        originalExpression: "last week",
      }
    );
  });

  it("resolves last month", () => {
    assert.deepEqual(
      parseTemporalConstraint("What happened last month?", options),
      {
        startDate: "2026-10-01",
        endDate: "2026-11-01",
        originalExpression: "last month",
      }
    );
  });

  it("resolves November 3 to its most recent occurrence", () => {
    assert.deepEqual(
      parseTemporalConstraint("What did I ask on November 3?", options),
      {
        startDate: "2026-11-03",
        endDate: "2026-11-04",
        originalExpression: "what did i ask on november 3?",
      }
    );
  });

  it("returns null when no supported date expression exists", () => {
    assert.equal(
      parseTemporalConstraint("What did I decide about PostgreSQL?", options),
      null
    );
  });
});
