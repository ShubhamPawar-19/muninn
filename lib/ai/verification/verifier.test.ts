
import assert from "node:assert/strict";
import test from "node:test";

import type { LLMProvider } from "@/lib/ai";
import type { ClaimEvidence } from "@/lib/ai/citations";

import { verifyClaims } from "./verifier";

function createProvider(content: string): LLMProvider {
    return {
        chat: async () => ({
            content,
            model: "test-model",
            done: true,
        }),
    };
}

function createClaim(
    claim: string,
    references: ClaimEvidence["references"]
): ClaimEvidence {
    return { claim, references };
}

function createReference(
    overrides: Partial<ClaimEvidence["references"][number]> = {}
): ClaimEvidence["references"][number] {
    return {
        id: "C1",
        type: "conversation",
        title: "user message",
        content: "I chose PostgreSQL.",
        sourceRole: "USER",
        sourceMessageId: "message-1",
        sourceQuote: "I chose PostgreSQL.",
        ...overrides,
    };
}

test("does not run verification when there are no claims", async () => {
    let called = false;

    const provider: LLMProvider = {
        chat: async () => {
            called = true;
            throw new Error("Should not be called.");
        },
    };

    const result = await verifyClaims([], provider);

    assert.equal(called, false);
    assert.equal(result.status, "NOT_RUN");
    assert.equal(result.semanticSupportVerified, false);
    assert.deepEqual(result.claims, []);
});

test("rejects user decision claims supported only by assistant messages", async () => {
    let called = false;

    const provider: LLMProvider = {
        chat: async () => {
            called = true;
            throw new Error("Should not be called.");
        },
    };

    const claim = createClaim(
        "You chose PostgreSQL.",
        [
            createReference({
                id: "C1",
                title: "assistant message",
                content: "I recommend PostgreSQL.",
                sourceRole: "ASSISTANT",
                sourceMessageId: "assistant-1",
                sourceQuote: "I recommend PostgreSQL.",
            }),
        ]
    );

    const result = await verifyClaims([claim], provider);

    assert.equal(called, false);
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.claims[0].status, "UNSUPPORTED");
    assert.equal(result.claims[0].attribution, "UNCONFIRMED");
    assert.equal(result.semanticSupportVerified, false);
});

test("does not treat a user question as confirmation of a decision", async () => {
    const provider = createProvider(JSON.stringify({
        results: [
            {
                index: 0,
                status: "UNSUPPORTED",
                attribution: "UNCONFIRMED",
                explanation:
                    "The user asked whether to use PostgreSQL but did not confirm a choice.",
            },
        ],
    }));

    const claim = createClaim(
        "You chose PostgreSQL.",
        [
            createReference({
                content: "Should I use PostgreSQL for this project?",
                sourceQuote: "Should I use PostgreSQL for this project?",
            }),
        ]
    );

    const result = await verifyClaims([claim], provider);

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.claims[0].status, "UNSUPPORTED");
    assert.equal(result.claims[0].attribution, "UNCONFIRMED");
    assert.equal(result.semanticSupportVerified, false);
});

test("accepts a decision supported by explicit user confirmation", async () => {
    const provider = createProvider(JSON.stringify({
        results: [
            {
                index: 0,
                status: "SUPPORTED",
                attribution: "USER_CONFIRMED",
                explanation:
                    "The user explicitly confirmed choosing PostgreSQL.",
            },
        ],
    }));

    const claim = createClaim(
        "You chose PostgreSQL.",
        [
            createReference({
                content:
                    "I compared PostgreSQL and MongoDB. I'll use PostgreSQL.",
                sourceQuote:
                    "I'll use PostgreSQL.",
            }),
        ]
    );

    const result = await verifyClaims([claim], provider);

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.claims[0].status, "SUPPORTED");
    assert.equal(result.claims[0].attribution, "USER_CONFIRMED");
    assert.equal(result.semanticSupportVerified, true);
});

test("allows assistant messages to support assistant recommendations", async () => {
    const provider = createProvider(JSON.stringify({
        results: [
            {
                index: 0,
                status: "SUPPORTED",
                attribution: "ASSISTANT_RECOMMENDATION",
                explanation:
                    "The assistant explicitly recommended PostgreSQL.",
            },
        ],
    }));

    const claim = createClaim(
        "The assistant recommended PostgreSQL.",
        [
            createReference({
                title: "assistant message",
                content: "I recommend PostgreSQL.",
                sourceRole: "ASSISTANT",
                sourceMessageId: "assistant-1",
                sourceQuote: "I recommend PostgreSQL.",
            }),
        ]
    );

    const result = await verifyClaims([claim], provider);

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.claims[0].status, "SUPPORTED");
    assert.equal(
        result.claims[0].attribution,
        "ASSISTANT_RECOMMENDATION"
    );
    assert.equal(result.semanticSupportVerified, true);
});

test("marks claims as insufficient when the model returns invalid JSON", async () => {
    const provider = createProvider("This is not valid JSON.");

    const claim = createClaim(
        "PostgreSQL supports relational data.",
        [
            createReference({
                id: "W1",
                type: "web",
                title: "PostgreSQL documentation",
                url: "https://www.postgresql.org/docs/",
                content: "PostgreSQL is a relational database.",
                sourceRole: undefined,
                sourceMessageId: undefined,
                sourceQuote: undefined,
            }),
        ]
    );

    const result = await verifyClaims([claim], provider);

    assert.equal(result.status, "FAILED");
    assert.equal(
        result.claims[0].status,
        "INSUFFICIENT_EVIDENCE"
    );
    assert.equal(result.semanticSupportVerified, false);
});

test("marks claims without resolved references as insufficient", async () => {
    const provider = createProvider("{}");

    const claim = createClaim("PostgreSQL supports relational data.", []);

    const result = await verifyClaims([claim], provider);

    assert.equal(result.status, "COMPLETED");
    assert.equal(
        result.claims[0].status,
        "INSUFFICIENT_EVIDENCE"
    );
    assert.equal(result.semanticSupportVerified, false);
});

test("rejects official-source claims without independently verified ownership", async () => {
    let called = false;

    const provider: LLMProvider = {
        chat: async () => {
            called = true;
            throw new Error("Should not be called.");
        },
    };

    const claim = createClaim(
        "This is the official HubSpot pricing.",
        [
            createReference({
                id: "W1",
                type: "web",
                title: "HubSpot pricing information",
                url: "https://example.com/pricing",
                content: "HubSpot Starter costs $20 per user per month.",
                sourceRole: undefined,
                sourceMessageId: undefined,
                sourceQuote: undefined,
                vendorName: "HubSpot",
                sourceKind: "LIKELY_VENDOR_OWNED",
                officialOwnershipVerified: false,
            }),
        ]
    );

    const result = await verifyClaims([claim], provider);

    assert.equal(called, false);
    assert.equal(result.status, "COMPLETED");
    assert.equal(
        result.claims[0].status,
        "INSUFFICIENT_EVIDENCE"
    );
    assert.equal(result.semanticSupportVerified, false);
});

test("rejects pricing claims when the user requested official pricing but ownership is unverified", async () => {
    let called = false;

    const provider: LLMProvider = {
        chat: async () => {
            called = true;
            throw new Error("Should not be called.");
        },
    };

    const claim = createClaim(
        "HubSpot Starter costs $20 per user per month.",
        [
            createReference({
                id: "W1",
                type: "web",
                title: "HubSpot pricing",
                url: "https://example.com/hubspot-pricing",
                content: "Starter costs $20 per user per month.",
                sourceRole: undefined,
                sourceMessageId: undefined,
                sourceQuote: undefined,
                vendorName: "HubSpot",
                sourceKind: "UNVERIFIED",
                officialOwnershipVerified: false,
            }),
        ]
    );

    const result = await verifyClaims(
        [claim],
        provider,
        "Find HubSpot pricing from its official website."
    );

    assert.equal(called, false);
    assert.equal(result.status, "COMPLETED");
    assert.equal(
        result.claims[0].status,
        "INSUFFICIENT_EVIDENCE"
    );
    assert.equal(result.semanticSupportVerified, false);
});

test("does not require official ownership for ordinary pricing questions", async () => {
    const provider = createProvider(JSON.stringify({
        results: [
            {
                index: 0,
                status: "SUPPORTED",
                attribution: "EXTERNAL_FACT",
                explanation:
                    "The third-party source directly states this price.",
            },
        ],
    }));

    const claim = createClaim(
        "HubSpot Starter costs $20 per user per month.",
        [
            createReference({
                id: "W1",
                type: "web",
                title: "Third-party pricing comparison",
                url: "https://example.com/pricing",
                content: "HubSpot Starter costs $20 per user per month.",
                sourceRole: undefined,
                sourceMessageId: undefined,
                sourceQuote: undefined,
                vendorName: "HubSpot",
                sourceKind: "UNVERIFIED",
                officialOwnershipVerified: false,
            }),
        ]
    );

    const result = await verifyClaims(
        [claim],
        provider,
        "How much does HubSpot Starter cost?"
    );

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.claims[0].status, "SUPPORTED");
    assert.equal(result.semanticSupportVerified, true);
});
