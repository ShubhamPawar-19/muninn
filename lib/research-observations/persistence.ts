
import { prisma } from "@/lib/prisma";
import { Prisma, type ResearchStatus } from "@prisma/client";

import {
  researchObservationSchema,
  type ResearchObservationCandidate,
} from "./schemas";

import { validateObservationEvidence } from "./validators";

export interface ResearchSourceInput {
  citationId: string;
  title: string;
  url: string;
  content: string;
  publishedDate: string | null;
}

export interface ResearchObservationInput {
  sourceUrl: string;
  observations: ResearchObservationCandidate[];
}

export interface PersistResearchInput {
  userId: string;
  messageId: string;
  query: string;
  status: ResearchStatus;
  startedAt: Date;
  completedAt: Date;
  error?: string | null;
  sources: ResearchSourceInput[];
  observations: ResearchObservationInput[];
}

type ResearchDatabase = Pick<
  Prisma.TransactionClient,
  "researchRun" | "source" | "researchObservation"
>;

async function getExistingResearchResult(
  db: ResearchDatabase,
  messageId: string
) {
  const researchRun = await db.researchRun.findUnique({
    where: { messageId },
  });

  if (!researchRun) {
    return null;
  }

  const sources = await db.source.findMany({
    where: { researchRunId: researchRun.id },
    select: { id: true },
  });

  const observationCount = await db.researchObservation.count({
    where: {
      sourceId: {
        in: sources.map((source) => source.id),
      },
    },
  });

  return {
    researchRun,
    sourceCount: sources.length,
    observationCount,
  };
}


export async function findExistingResearchResult(
  userId: string,
  messageId: string
) {
  const sourceMessage = await prisma.message.findFirst({
    where: {
      id: messageId,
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

  return getExistingResearchResult(prisma, messageId);
}


export async function persistResearchInTransaction(
  tx: Prisma.TransactionClient,
  input: PersistResearchInput
) {
  // Verify that the source message belongs to the specified user.
  const sourceMessage = await tx.message.findFirst({
    where: {
      id: input.messageId,
      role: "USER",
      conversation: {
        userId: input.userId,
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

  // Return existing data if this message was already processed.
  const existingResult = await getExistingResearchResult(
    tx,
    input.messageId
  );

  if (existingResult) {
    return existingResult;
  }

  const researchRun = await tx.researchRun.create({
    data: {
      query: input.query,
      status: input.status,
      startedAt: input.startedAt,
      completedAt: input.completedAt,
      error: input.error ?? null,
      messageId: input.messageId,
    },
  });

  const sourcesByUrl = new Map<string, string>();

  for (const source of input.sources) {
    // Avoid duplicate URLs within the same research run.
    if (sourcesByUrl.has(source.url)) {
      continue;
    }

    const publishedAt = source.publishedDate
      ? new Date(source.publishedDate)
      : null;

    const validPublishedAt =
      publishedAt && !Number.isNaN(publishedAt.getTime())
        ? publishedAt
        : null;

    let domain: string | null = null;

    try {
      domain = new URL(source.url).hostname;
    } catch {
      domain = null;
    }

    const created = await tx.source.create({
      data: {
        title: source.title,
        url: source.url,
        domain,
        snippet: source.content,
        publishedAt: validPublishedAt,
        citationId: source.citationId,
        researchRunId: researchRun.id,
      },
    });

    sourcesByUrl.set(source.url, created.id);
  }

  let observationCount = 0;

  for (const item of input.observations) {
    const source = input.sources.find(
      (candidate) => candidate.url === item.sourceUrl
    );

    const sourceId = sourcesByUrl.get(item.sourceUrl);

    if (!source || !sourceId) {
      throw new Error(
        `Observation source not found: ${item.sourceUrl}`
      );
    }

    for (const candidate of item.observations) {
      const parsed =
        researchObservationSchema.safeParse(candidate);

      if (!parsed.success) {
        throw new Error("Invalid research observation candidate.");
      }

      const observation = parsed.data;

      const evidence = validateObservationEvidence(
        observation,
        source.content
      );

      if (!evidence.valid) {
        throw new Error(
          evidence.reason ??
            "Observation evidence validation failed."
        );
      }

      await tx.researchObservation.create({
        data: {
          entity: observation.entity,
          category: observation.category,
          attribute: observation.attribute,
          value: observation.value,
          numericValue:
            observation.numericValue === null
              ? null
              : new Prisma.Decimal(observation.numericValue),
          currency: observation.currency,
          unit: observation.unit,
          plan: observation.plan,
          conditions: observation.conditions,
          details:
            observation.details === null
              ? Prisma.JsonNull
              : (observation.details as Prisma.InputJsonValue),
          evidenceQuote: observation.evidenceQuote,
          sourceId,
        },
      });

      observationCount++;
    }
  }

  return {
    researchRun,
    sourceCount: sourcesByUrl.size,
    observationCount,
  };
}

export async function persistResearch(
  input: PersistResearchInput
) {
  try {
    return await prisma.$transaction((tx) =>
      persistResearchInTransaction(tx, input)
    );
  } catch (error) {
    // Another worker may have created this research run
    // between our initial lookup and the unique insert.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existingResult = await getExistingResearchResult(
        prisma,
        input.messageId
      );

      if (existingResult) {
        return existingResult;
      }
    }

    throw error;
  }
}
