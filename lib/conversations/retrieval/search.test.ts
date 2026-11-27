import assert from "node:assert/strict";
import test from "node:test";

import { MessageRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { searchConversations } from "./search";

async function createTestContext() {
    const user = await prisma.user.create({
        data: {},
    });

    const conversation = await prisma.conversation.create({
        data: {
            userId: user.id,
            title: "Conversation retrieval test",
        },
    });

    const messages = await prisma.message.createMany({
        data: [
            {
                conversationId: conversation.id,
                role: MessageRole.USER,
                content: "I decided to use PostgreSQL for my application.",
                createdAt: new Date("2026-11-24T10:00:00.000Z"),
            },
            {
                conversationId: conversation.id,
                role: MessageRole.ASSISTANT,
                content: "PostgreSQL is a reliable relational database.",
                createdAt: new Date("2026-11-24T10:01:00.000Z"),
            },
            {
                conversationId: conversation.id,
                role: MessageRole.USER,
                content: "What are the hosting costs?",
                createdAt: new Date("2026-11-25T10:00:00.000Z"),
            },
        ],
    });

    return { user, conversation, messages };
}

test("finds messages containing the search phrase", async () => {
    const context = await createTestContext();

    try {
        const result = await searchConversations({
            userId: context.user.id,
            query: "PostgreSQL",
        });

        assert.equal(result.total, 2);
        assert.ok(result.messages.every((message) =>
            message.content.toLowerCase().includes("postgresql")
        ));
    } finally {
        await prisma.user.delete({ where: { id: context.user.id } });
    }
});

test("filters messages by date range", async () => {
    const context = await createTestContext();

    try {
        const result = await searchConversations({
            userId: context.user.id,
            query: "hosting",
            startDate: new Date("2026-11-25T00:00:00.000Z"),
            endDate: new Date("2026-11-26T00:00:00.000Z"),
        });

        assert.equal(result.total, 1);
        assert.equal(result.messages[0].content, "What are the hosting costs?");
    } finally {
        await prisma.user.delete({ where: { id: context.user.id } });
    }
});

test("does not return another user's messages", async () => {
    const context = await createTestContext();

    try {
        const result = await searchConversations({
            userId: "nonexistent-user",
            query: "PostgreSQL",
        });

        assert.equal(result.total, 0);
    } finally {
        await prisma.user.delete({ where: { id: context.user.id } });
    }
});

test("returns no results for an empty query", async () => {
    const result = await searchConversations({
        userId: "nonexistent-user",
        query: "   ",
    });

    assert.deepEqual(result.messages, []);
    assert.equal(result.total, 0);
});

test("respects the result limit", async () => {
    const context = await createTestContext();

    try {
        const result = await searchConversations({
            userId: context.user.id,
            query: "PostgreSQL",
            limit: 1,
        });

        assert.equal(result.total, 1);
    } finally {
        await prisma.user.delete({ where: { id: context.user.id } });
    }
});