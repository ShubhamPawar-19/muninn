import { prisma } from "@/lib/prisma";
import { extractMemories } from "./extractor";
import { persistMemoriesInTransaction } from "./persistence";
import type { LLMProvider } from "@/lib/ai/types";

export interface ClaimExtractionInput {
    userId: string;
    sourceMessageId: string;
}

export type ClaimExtractionResult =
    | {
        claimed: true;
        extractionId: string;
        attemptCount: number;
    }
    | {
        claimed: false;
        status: "RUNNING" | "COMPLETED";
    };

export type ProcessMemoryResult =
    | {
        processed: true;
        extractionId: string;
        attemptCount: number;
        memoriesSaved: number;
        rejectedCount: number;
        model: string;
    }
    | {
        processed: false;
        status: "RUNNING" | "COMPLETED";
    };

function isUniqueConstraintError(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
    );
}

export async function claimMemoryExtraction({
    userId,
    sourceMessageId,
}: ClaimExtractionInput): Promise<ClaimExtractionResult> {
    try {

        return await prisma.$transaction(
            async (tx) => {
                // Verify that the source belongs to this user.
                const sourceMessage = await tx.message.findFirst({
                    where: {
                        id: sourceMessageId,
                        role: "USER",
                        conversation: {
                            userId,
                        },
                    },
                    select: {
                        id: true,
                    },
                });

                if (!sourceMessage) {
                    throw new Error(
                        "Source user message not found for the specified user."
                    );
                }

                // Create the extraction record before calling the LLM.
                const extraction = await tx.memoryExtraction.create({
                    data: {
                        sourceMessageId,
                        status: "RUNNING",
                        attemptCount: 1,
                        startedAt: new Date(),
                    },
                });

                return {
                    claimed: true,
                    extractionId: extraction.id,
                    attemptCount: extraction.attemptCount,
                };
            },
            {
                maxWait: 10_000,
                timeout: 10_000,
            }
        );

    } catch (error) {
        // A unique constraint conflict means another request
        // has already claimed this source message.
        if (!isUniqueConstraintError(error)) {
            throw error;
        }
    }

    const sourceMessage = await prisma.message.findFirst({
        where: {
            id: sourceMessageId,
            role: "USER",
            conversation: { userId },
        },
        select: { id: true },
    });

    if (!sourceMessage) {
        throw new Error("Source user message not found for the specified user.");
    }

    // Check the existing extraction record.
    const existing = await prisma.memoryExtraction.findUnique({
        where: {
            sourceMessageId,
        },
    });

    if (!existing) {
        throw new Error(
            "Extraction record disappeared after a claim conflict."
        );
    }

    // Allow a failed extraction to be claimed again.
    if (existing.status === "FAILED") {
        const retry = await prisma.memoryExtraction.updateMany({
            where: {
                id: existing.id,
                status: "FAILED",
            },
            data: {
                status: "RUNNING",
                attemptCount: {
                    increment: 1,
                },
                startedAt: new Date(),
                completedAt: null,
                lastError: null,
            },
        });

        if (retry.count === 1) {
            const updated = await prisma.memoryExtraction.findUniqueOrThrow({
                where: {
                    id: existing.id,
                },
                select: {
                    id: true,
                    attemptCount: true,
                },
            });

            return {
                claimed: true,
                extractionId: updated.id,
                attemptCount: updated.attemptCount,
            };
        }
    }

    // RUNNING or COMPLETED means another request has claimed
    // or already processed this message.
    const current = await prisma.memoryExtraction.findUniqueOrThrow({
        where: {
            sourceMessageId,
        },
        select: {
            status: true,
        },
    });

    if (current.status === "RUNNING" || current.status === "COMPLETED") {
        return {
            claimed: false,
            status: current.status,
        };
    }

    throw new Error("Unable to claim memory extraction.");
}

export async function processUserMessageMemory(
    {
        userId,
        sourceMessageId,
    }: ClaimExtractionInput,
    provider?: LLMProvider
): Promise<ProcessMemoryResult> {
    // Step 1: Claim the message.
    const claim = await claimMemoryExtraction({
        userId,
        sourceMessageId,
    });

    if (!claim.claimed) {
        return {
            processed: false,
            status: claim.status,
        };
    }

    try {
        // Step 2: Load the original message from the database.
        const sourceMessage = await prisma.message.findFirst({
            where: {
                id: sourceMessageId,
                role: "USER",
                conversation: { userId },
            },
            select: {
                content: true,
            },
        });

        if (!sourceMessage) {
            throw new Error(
                "Source user message not found for the specified user."
            );
        }

        // Step 3: Extract memories using the LLM.
        const extraction = await extractMemories(
            sourceMessage.content,
            provider
        );

        // Step 4: Save memories and mark extraction complete atomically.
        const savedMemories = await prisma.$transaction(
            async (tx) => {
                const memories = await persistMemoriesInTransaction(tx, {
                    userId,
                    sourceMessageId,
                    memories: extraction.memories,
                });

                const completed = await tx.memoryExtraction.updateMany({
                    where: {
                        id: claim.extractionId,
                        status: "RUNNING",
                    },
                    data: {
                        status: "COMPLETED",
                        completedAt: new Date(),
                        lastError: null,
                    },
                });

                if (completed.count !== 1) {
                    throw new Error(
                        "Unable to mark memory extraction as completed."
                    );
                }

                return memories;
            },
            {
                maxWait: 10_000,
                timeout: 20_000,
            }
        );

        return {
            processed: true,
            extractionId: claim.extractionId,
            attemptCount: claim.attemptCount,
            memoriesSaved: savedMemories.length,
            rejectedCount: extraction.rejectedCount,
            model: extraction.model,
        };
    } catch (error) {
        // Step 5: Record failure so the extraction can be retried.
        const errorMessage =
            error instanceof Error
                ? error.message.slice(0, 2000)
                : "Unknown memory extraction error.";

        try {
            await prisma.memoryExtraction.updateMany({
                where: {
                    id: claim.extractionId,
                    status: "RUNNING",
                },
                data: {
                    status: "FAILED",
                    lastError: errorMessage,
                    completedAt: null,
                },
            });
        } catch (trackingError) {
            console.error(
                "Failed to update memory extraction status:",
                trackingError
            );
        }

        throw error;
    }
}
