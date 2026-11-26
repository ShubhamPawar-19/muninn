
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "@/lib/prisma";
import { claimMemoryExtraction } from "./processor";

async function createTestMessage() {
    const user = await prisma.user.create({ data: {} });

    const conversation = await prisma.conversation.create({
        data: {
            userId: user.id,
            title: "Extraction claim test",
        },
    });

    const message = await prisma.message.create({
        data: {
            conversationId: conversation.id,
            role: "USER",
            content: "I'm building Muninn.",
        },
    });

    return { user, conversation, message };
}

describe("claimMemoryExtraction", () => {
    it("prevents another user from accessing an extraction status", async () => {
        const context = await createTestMessage();
        const anotherUser = await prisma.user.create({ data: {} });

        try {
            // User A creates the extraction record.
            await claimMemoryExtraction({
                userId: context.user.id,
                sourceMessageId: context.message.id,
            });

            // User B attempts to inspect the same message.
            await assert.rejects(
                claimMemoryExtraction({
                    userId: anotherUser.id,
                    sourceMessageId: context.message.id,
                }),
                /Source user message not found/
            );
        } finally {
            await prisma.user.delete({ where: { id: context.user.id } });
            await prisma.user.delete({ where: { id: anotherUser.id } });
        }
    });

    it("allows the first request to claim a message", async () => {
        const context = await createTestMessage();

        try {
            const result = await claimMemoryExtraction({
                userId: context.user.id,
                sourceMessageId: context.message.id,
            });

            assert.equal(result.claimed, true);

            if (result.claimed) {
                assert.equal(result.attemptCount, 1);
            }
        } finally {
            await prisma.user.delete({
                where: { id: context.user.id },
            });
        }
    });

    it("rejects a duplicate claim for the same message", async () => {
        const context = await createTestMessage();

        try {
            const first = await claimMemoryExtraction({
                userId: context.user.id,
                sourceMessageId: context.message.id,
            });

            const second = await claimMemoryExtraction({
                userId: context.user.id,
                sourceMessageId: context.message.id,
            });

            assert.equal(first.claimed, true);
            assert.deepEqual(second, {
                claimed: false,
                status: "RUNNING",
            });
        } finally {
            await prisma.user.delete({
                where: { id: context.user.id },
            });
        }
    });

    it("allows retry after a failed extraction", async () => {
        const context = await createTestMessage();

        try {
            const first = await claimMemoryExtraction({
                userId: context.user.id,
                sourceMessageId: context.message.id,
            });

            assert.equal(first.claimed, true);

            if (!first.claimed) {
                throw new Error("Expected initial claim to succeed.");
            }

            await prisma.memoryExtraction.update({
                where: {
                    sourceMessageId: context.message.id,
                },
                data: {
                    status: "FAILED",
                    lastError: "Simulated extraction failure",
                },
            });

            const retry = await claimMemoryExtraction({
                userId: context.user.id,
                sourceMessageId: context.message.id,
            });

            assert.equal(retry.claimed, true);

            if (retry.claimed) {
                assert.equal(retry.attemptCount, 2);
            }
        } finally {
            await prisma.user.delete({
                where: { id: context.user.id },
            });
        }
    });
});
