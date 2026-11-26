
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import type { LLMProvider, ChatRequest, ChatResponse } from "@/lib/ai/types";
import { processUserMessageMemory } from "./processor";

class MockLLMProvider implements LLMProvider {
    async chat(_request: ChatRequest): Promise<ChatResponse> {
        return {
            content: JSON.stringify({
                memories: [
                    {
                        type: "FACT",
                        content: "The user is building Muninn.",
                        sourceQuote: "I'm building Muninn.",
                        temporalText: null,
                        occurredAt: null,
                        validFrom: null,
                        validTo: null,
                        confidence: 0.99,
                    },
                ],
            }),
            model: "mock-model",
            done: true,
        };
    }
}

async function createTestMessage() {
    const user = await prisma.user.create({ data: {} });

    const conversation = await prisma.conversation.create({
        data: {
            userId: user.id,
            title: "Processor integration test",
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

describe("processUserMessageMemory", () => {

it("marks extraction as failed and allows a successful retry", async () => {
    const context = await createTestMessage();

    const failingProvider: LLMProvider = {
        async chat(): Promise<ChatResponse> {
            throw new Error("Simulated LLM failure");
        },
    };

    try {
        await assert.rejects(
            processUserMessageMemory(
                {
                    userId: context.user.id,
                    sourceMessageId: context.message.id,
                },
                failingProvider
            ),
            /Simulated LLM failure/
        );

        const failedExtraction = await prisma.memoryExtraction.findUnique({
            where: { sourceMessageId: context.message.id },
        });

        assert.equal(failedExtraction?.status, "FAILED");
        assert.equal(
            failedExtraction?.lastError,
            "Simulated LLM failure"
        );

        // Retry with a working provider.
        const retryResult = await processUserMessageMemory(
            {
                userId: context.user.id,
                sourceMessageId: context.message.id,
            },
            new MockLLMProvider()
        );

        assert.equal(retryResult.processed, true);

        if (!retryResult.processed) {
            throw new Error("Expected retry to succeed.");
        }

        assert.equal(retryResult.attemptCount, 2);
        assert.equal(retryResult.memoriesSaved, 1);

        const completedExtraction = await prisma.memoryExtraction.findUnique({
            where: { sourceMessageId: context.message.id },
        });

        assert.equal(completedExtraction?.status, "COMPLETED");
        assert.equal(completedExtraction?.attemptCount, 2);
        assert.equal(completedExtraction?.lastError, null);
    } finally {
        await prisma.user.delete({
            where: { id: context.user.id },
        });
    }
});

    it("marks extraction completed when no memories are found", async () => {
        const context = await createTestMessage();

        const emptyProvider: LLMProvider = {
            async chat(): Promise<ChatResponse> {
                return {
                    content: JSON.stringify({ memories: [] }),
                    model: "mock-model",
                    done: true,
                };
            },
        };

        try {
            const result = await processUserMessageMemory(
                {
                    userId: context.user.id,
                    sourceMessageId: context.message.id,
                },
                emptyProvider
            );

            assert.equal(result.processed, true);

            if (!result.processed) {
                throw new Error("Expected processing to succeed.");
            }

            assert.equal(result.memoriesSaved, 0);

            const extraction = await prisma.memoryExtraction.findUnique({
                where: { sourceMessageId: context.message.id },
            });

            assert.equal(extraction?.status, "COMPLETED");

            const memories = await prisma.memory.findMany({
                where: { sourceMessageId: context.message.id },
            });

            assert.equal(memories.length, 0);
        } finally {
            await prisma.user.delete({
                where: { id: context.user.id },
            });
        }
    });

    it("extracts, persists, and completes successfully", async () => {
        const context = await createTestMessage();

        try {
            const result = await processUserMessageMemory(
                {
                    userId: context.user.id,
                    sourceMessageId: context.message.id,
                },
                new MockLLMProvider()
            );

            assert.equal(result.processed, true);

            if (!result.processed) {
                throw new Error("Expected processing to succeed.");
            }

            assert.equal(result.memoriesSaved, 1);
            assert.equal(result.rejectedCount, 0);
            assert.equal(result.model, "mock-model");

            const extraction = await prisma.memoryExtraction.findUnique({
                where: { sourceMessageId: context.message.id },
            });

            assert.equal(extraction?.status, "COMPLETED");

            const memories = await prisma.memory.findMany({
                where: { sourceMessageId: context.message.id },
            });

            assert.equal(memories.length, 1);
            assert.equal(memories[0].content, "The user is building Muninn.");
        } finally {
            await prisma.user.delete({
                where: { id: context.user.id },
            });
        }
    });
});
