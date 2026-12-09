
import assert from "node:assert/strict";
import test from "node:test";

import { understandQuery } from "@/lib/memory/retrieval/query-understanding/understand";
import {
    planWebSearchQuery,
    planReleaseDetailsQuery,
} from "./query-planner";

const OPTIONS = {
    referenceDate: new Date("2026-11-27T10:00:00.000Z"),
    timeZone: "Asia/Kolkata",
};

test("adds release context to latest version questions", () => {
    const understanding = understandQuery(
        "What is the latest PostgreSQL version?",
        OPTIONS
    );

    const query = planWebSearchQuery(understanding);

    assert.equal(
        query,
        "PostgreSQL latest major release official announcement"
    );
});

test("adds pricing context to pricing questions", () => {
    const understanding = understandQuery(
        "What is the pricing of Neon?",
        OPTIONS
    );

    const query = planWebSearchQuery(understanding);

    assert.equal(
        query,
        "Neon current pricing plans monthly billing official pricing page"
    );
});

test("does not search the web for historical questions", () => {
    const understanding = understandQuery(
        "What did I ask you about PostgreSQL last Tuesday?",
        OPTIONS
    );

    assert.equal(planWebSearchQuery(understanding), null);
});

test("preserves the original query for general research questions", () => {
    const originalQuery =
        "How do I configure connection pooling in PostgreSQL?";

    const understanding = understandQuery(originalQuery, OPTIONS);

    assert.equal(
        planWebSearchQuery(understanding),
        originalQuery
    );
});
test("plans a targeted release details search", () => {
    assert.equal(
        planReleaseDetailsQuery("PostgreSQL", "19"),
        "PostgreSQL 19 release notes features"
    );
});

test("rejects an empty subject or version", () => {
    assert.equal(planReleaseDetailsQuery("", "19"), null);
    assert.equal(planReleaseDetailsQuery("PostgreSQL", ""), null);
});

test("rejects an invalid discovered version", () => {
    assert.equal(
        planReleaseDetailsQuery("PostgreSQL", "latest"),
        null
    );

    assert.equal(
        planReleaseDetailsQuery("PostgreSQL", "19 RC 2"),
        null
    );
});

test("extracts CRM without treating research as an entity", () => {
    const understanding = understandQuery(
        "Research and shortlist 5 CRM tools for a 20-person sales team, including pricing.",
        OPTIONS
    );

    assert.deepEqual(understanding.entities, ["CRM"]);
});