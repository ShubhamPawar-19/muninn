
import assert from "node:assert/strict";
import test from "node:test";

import { buildResearchBrief } from "./builder";

test("extracts category and requested product count", () => {
    const brief = buildResearchBrief(
        "Research and shortlist 5 CRM tools."
    );

    assert.equal(brief.category, "CRM");
    assert.equal(brief.requestedProductCount, 5);
});

test("extracts team size from the original query", () => {
    const brief = buildResearchBrief(
        "Find CRM tools for a 20-person sales team."
    );

    assert.equal(brief.teamSize, 20);
});

test("preserves explicit product requirements", () => {
    const query =
        "Research CRM tools with WhatsApp integration, lead assignment, and follow-up automation.";

    const brief = buildResearchBrief(query);

    assert.ok(
        brief.requirements.some((item) =>
            /WhatsApp integration/i.test(item)
        )
    );

    assert.ok(
        brief.requirements.some((item) =>
            /lead assignment/i.test(item)
        )
    );

    assert.ok(
        brief.requirements.some((item) =>
            /follow-up automation/i.test(item)
        )
    );
});

test("detects requested research dimensions", () => {
    const brief = buildResearchBrief(
        "Compare CRM tools by pricing, features, user limits, and restrictions."
    );

    assert.deepEqual(brief.researchDimensions, [
        "PRICING",
        "FEATURES",
        "USER_LIMITS",
        "RESTRICTIONS",
    ]);
});

test("does not invent requirements that the user did not request", () => {
    const brief = buildResearchBrief("Research CRM software.");

    assert.deepEqual(brief.requirements, []);
});

test("preserves the original query without modification", () => {
    const query =
        "  Research CRM tools for a 20-person team.  ";

    const brief = buildResearchBrief(query);

    assert.equal(brief.originalQuery, query);
});

test("returns null for unspecified count and team size", () => {
    const brief = buildResearchBrief("Research CRM software.");

    assert.equal(brief.requestedProductCount, null);
    assert.equal(brief.teamSize, null);
});

test("returns an empty dimension list when no dimensions are requested", () => {
    const brief = buildResearchBrief("Find CRM software.");

    assert.deepEqual(brief.researchDimensions, []);
});

test("does not interpret unrelated numbers as product count or team size", () => {
    const brief = buildResearchBrief(
        "Research CRM software released in 2025 with 10 integrations."
    );

    assert.equal(brief.requestedProductCount, null);
    assert.equal(brief.teamSize, null);
});

test("extracts product count when category contains multiple words", () => {
    const brief = buildResearchBrief(
        "Compare three email marketing platforms."
    );

    assert.equal(brief.requestedProductCount, 3);
    assert.equal(brief.category, "EMAIL MARKETING");
});

test("extracts team size from sales representative phrasing", () => {
    const brief = buildResearchBrief(
        "Find CRM tools for 20 sales reps."
    );

    assert.equal(brief.teamSize, 20);
});

test("extracts team size from person-based phrasing", () => {
    const brief = buildResearchBrief(
        "Compare CRM tools for a 15-person sales team."
    );

    assert.equal(brief.teamSize, 15);
});

test("does not treat a release year as requested product count", () => {
    const brief = buildResearchBrief(
        "Research CRM tools released in 2025."
    );

    assert.equal(brief.requestedProductCount, null);
});

test("does not duplicate generic automation when a specific automation requirement exists", () => {
    const brief = buildResearchBrief(
        "Find CRM tools with follow-up automation."
    );

    assert.deepEqual(brief.requirements, [
        "follow-up automation",
    ]);
});

test("does not infer a team size from unrelated user-limit requirements", () => {
    const brief = buildResearchBrief(
        "Compare CRM tools with a 20-user plan."
    );

    assert.equal(brief.teamSize, null);
});