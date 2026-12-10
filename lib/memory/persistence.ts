
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import {
  memoryCandidateSchema,
  type MemoryCandidate,
} from "./schemas";
import { validateMemoryEvidence } from "./validators";

export interface PersistMemoriesInput {
  userId: string;
  sourceMessageId: string;
  memories: MemoryCandidate[];
}

export async function persistMemoriesInTransaction(
  tx: Prisma.TransactionClient,
  { userId, sourceMessageId, memories }: PersistMemoriesInput
) {
  if (memories.length === 0) {
    return [];
  }

  const sourceMessage = await tx.message.findFirst({
    where: {
      id: sourceMessageId,
      role: "USER",
      conversation: { userId },
    },
    select: {
      id: true,
      content: true,
    },
  });

  if (!sourceMessage) {
    throw new Error(
      "Source user message not found for the specified user."
    );
  }

  const createdMemories = [];

  for (const candidate of memories) {
    const parsed = memoryCandidateSchema.safeParse(candidate);

    if (!parsed.success) {
      throw new Error("Invalid memory candidate.");
    }

    const memory = parsed.data;

    const evidence = validateMemoryEvidence(
      memory,
      sourceMessage.content
    );

    if (!evidence.valid) {
      throw new Error(
        evidence.reason ?? "Memory evidence validation failed."
      );
    }

    const created = await tx.memory.create({
      data: {
        type: memory.type,
        content: memory.content,
        sourceQuote: memory.sourceQuote,
        temporalText: memory.temporalText,
        occurredAt: memory.occurredAt
          ? new Date(memory.occurredAt)
          : null,
        validFrom: memory.validFrom
          ? new Date(memory.validFrom)
          : null,
        validTo: memory.validTo
          ? new Date(memory.validTo)
          : null,
        confidence: memory.confidence,
        userId,
        sourceMessageId,
      },
    });

    createdMemories.push(created);
  }

  return createdMemories;
}

// Keep the existing public function working for current callers and tests.
export async function persistMemories(input: PersistMemoriesInput) {
  return prisma.$transaction(
    (tx) => persistMemoriesInTransaction(tx, input),
    {
      maxWait: 10_000,
      timeout: 20_000,
    }
  );
}

