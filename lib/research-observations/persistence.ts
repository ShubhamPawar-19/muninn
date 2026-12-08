
import { prisma } from "@/lib/prisma";
import {
  Prisma,
  type ResearchStatus,
} from "@prisma/client";

import type { ResearchSourceKind } from "@/lib/search/types";

import {
  researchObservationSchema,
  type ResearchObservationCandidate,
} from "./schemas";

import { validateObservationEvidence } from "./validators";

export const MAX_RESEARCH_EXTRACTION_ATTEMPTS = 5;
export const RESEARCH_SOURCE_STALE_AFTER_MS = 5 * 60 * 1000;
export const RESEARCH_RECOVERY_COOLDOWN_MS = 5 * 60 * 1000;

export interface ResearchSourceInput {
  citationId: string | null;
  title: string;
  url: string;
  content: string;
  publishedDate: string | null;
  vendorName?: string | null;
  sourceKind?: ResearchSourceKind;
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
        vendorName: source.vendorName ?? null,
        sourceKind: source.sourceKind ?? "UNVERIFIED",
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
        throw new Error(
          "Invalid research observation candidate."
        );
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
    return await prisma.$transaction(
      (tx) => persistResearchInTransaction(tx, input),
      {
        maxWait: 15_000,
        timeout: 30_000,
      }
    );
  } catch (error) {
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

// -----------------------------------------------------------------------------
// Recoverable research processing
// -----------------------------------------------------------------------------

export interface PrepareResearchInput {
  userId: string;
  messageId: string;
  query: string;
  startedAt: Date;
  webStatus: "SUCCESS" | "PARTIAL" | "FAILED";
  sources: ResearchSourceInput[];
}

export async function getOrCreateResearchRun(
  input: PrepareResearchInput
) {
  return prisma.$transaction(async (tx) => {
    const sourceMessage = await tx.message.findFirst({
      where: {
        id: input.messageId,
        role: "USER",
        conversation: {
          userId: input.userId,
        },
      },
      select: { id: true },
    });

    if (!sourceMessage) {
      throw new Error(
        "Source user message not found for the specified user."
      );
    }

    const researchRun = await tx.researchRun.upsert({
      where: { messageId: input.messageId },
      create: {
        query: input.query,
        status: "PENDING",
        webStatus: input.webStatus,
        startedAt: input.startedAt,
        messageId: input.messageId,
      },
      update: {
        query: input.query,
      },
    });

    // Backfill older runs without overwriting an existing web result.
    if (researchRun.webStatus === null) {
      await tx.researchRun.update({
        where: { id: researchRun.id },
        data: { webStatus: input.webStatus },
      });
    }

    const uniqueSources = new Map<string, ResearchSourceInput>();

    for (const source of input.sources) {
      if (!uniqueSources.has(source.url)) {
        uniqueSources.set(source.url, source);
      }
    }

    // Persist sources before extraction.
    for (const source of uniqueSources.values()) {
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
        // Keep the source even if its URL cannot be parsed.
      }

      // Only update provenance when incoming metadata is present.
      // This prevents an incomplete recovery payload from replacing
      // previously persisted provenance with null or UNVERIFIED.
      const provenanceUpdate: {
        vendorName?: string;
        sourceKind?: ResearchSourceKind;
      } = {};

      if (source.vendorName != null) {
        provenanceUpdate.vendorName = source.vendorName;
      }

      if (source.sourceKind != null) {
        provenanceUpdate.sourceKind = source.sourceKind;
      }

      await tx.source.upsert({
        where: {
          researchRunId_url: {
            researchRunId: researchRun.id,
            url: source.url,
          },
        },
        create: {
          title: source.title,
          url: source.url,
          domain,
          snippet: source.content,
          publishedAt: validPublishedAt,
          citationId: source.citationId,
          researchRunId: researchRun.id,
          vendorName: source.vendorName ?? null,
          sourceKind: source.sourceKind ?? "UNVERIFIED",
        },
        update: {
          title: source.title,
          domain,
          snippet: source.content,
          publishedAt: validPublishedAt,
          citationId: source.citationId,
          ...provenanceUpdate,
        },
      });
    }

    // Backward compatibility: sources with observations are completed.
    const existingSources = await tx.source.findMany({
      where: { researchRunId: researchRun.id },
      select: {
        id: true,
        extractionStatus: true,
        _count: {
          select: { observations: true },
        },
      },
    });

    for (const source of existingSources) {
      if (
        source._count.observations > 0 &&
        source.extractionStatus !== "COMPLETED"
      ) {
        await tx.source.update({
          where: { id: source.id },
          data: {
            extractionStatus: "COMPLETED",
            lastError: null,
            completedAt: new Date(),
          },
        });
      }
    }

    // Do not overwrite startedAt: it represents the original run time.
    const updatedResearchRun = await tx.researchRun.update({
      where: { id: researchRun.id },
      data: {
        status: "RUNNING",
        completedAt: null,
        error: null,
      },
    });

    return {
      researchRun: updatedResearchRun,
      sources: await tx.source.findMany({
        where: { researchRunId: researchRun.id },
        orderBy: { retrievedAt: "asc" },
        select: {
          id: true,
          title: true,
          url: true,
          snippet: true,
          extractionStatus: true,
          vendorName: true,
          sourceKind: true,
          _count: {
            select: { observations: true },
          },
        },
      }),
    };
  }, {
    maxWait: 15_000,
    timeout: 30_000,
  });
}

export async function claimResearchSource(
  sourceId: string,
  staleAfterMs = RESEARCH_SOURCE_STALE_AFTER_MS
) {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - staleAfterMs);

  // startedAt is the claim token. A stale worker cannot overwrite
  // the result of a newer worker that has reclaimed this source.
  const claimToken = now;

  const claimed = await prisma.source.updateMany({
    where: {
      id: sourceId,
      attemptCount: {
        lt: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
      },
      OR: [
        { extractionStatus: "PENDING" },
        { extractionStatus: "FAILED" },
        {
          extractionStatus: "RUNNING",
          updatedAt: { lt: staleBefore },
        },
      ],
    },
    data: {
      extractionStatus: "RUNNING",
      attemptCount: { increment: 1 },
      lastError: null,
      startedAt: claimToken,
      completedAt: null,
      updatedAt: claimToken,
    },
  });

  if (claimed.count !== 1) {
    return null;
  }

  const source = await prisma.source.findUnique({
    where: { id: sourceId },
    select: {
      id: true,
      title: true,
      url: true,
      snippet: true,
      vendorName: true,
      sourceKind: true,
      extractionStatus: true,
    },
  });

  if (!source) {
    return null;
  }

  return {
    source,
    claimToken,
  };
}


export async function completeResearchSource(
  userId: string,
  sourceId: string,
  claimToken: Date,
  observations: ResearchObservationCandidate[]
) {
  return prisma.$transaction(
    async (tx) => {
      const source = await tx.source.findFirst({
        where: {
          id: sourceId,
          extractionStatus: "RUNNING",
          startedAt: claimToken,
          researchRun: {
            message: {
              conversation: { userId },
            },
          },
        },
        select: {
          id: true,
          snippet: true,
        },
      });

      if (!source) {
        throw new Error(
          "Research source claim was lost or source ownership is invalid."
        );
      }

      const content = source.snippet ?? "";

      const validatedObservations = observations.map((candidate) => {
        const parsed = researchObservationSchema.safeParse(candidate);

        if (!parsed.success) {
          throw new Error(
            "Invalid research observation candidate."
          );
        }

        const observation = parsed.data;

        const evidence = validateObservationEvidence(
          observation,
          content
        );

        if (!evidence.valid) {
          throw new Error(
            evidence.reason ??
              "Observation evidence validation failed."
          );
        }

        return observation;
      });

      const completed = await tx.source.updateMany({
        where: {
          id: sourceId,
          extractionStatus: "RUNNING",
          startedAt: claimToken,
        },
        data: {
          extractionStatus: "COMPLETED",
          lastError: null,
          completedAt: new Date(),
        },
      });

      if (completed.count !== 1) {
        throw new Error("Research source claim was lost.");
      }

      // Delete and recreate observations atomically.
      await tx.researchObservation.deleteMany({
        where: { sourceId },
      });

      if (validatedObservations.length > 0) {
        await tx.researchObservation.createMany({
          data: validatedObservations.map((observation) => ({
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
          })),
        });
      }

      return {
        sourceId,
        observationCount: validatedObservations.length,
      };
    },
    {
      maxWait: 15_000,
      timeout: 30_000,
    }
  );
}


export async function failResearchSource(
  sourceId: string,
  claimToken: Date,
  error: unknown
) {
  const message =
    error instanceof Error
      ? error.message
      : String(error);

  return prisma.source.updateMany({
    where: {
      id: sourceId,
      extractionStatus: "RUNNING",
      startedAt: claimToken,
    },
    data: {
      extractionStatus: "FAILED",
      lastError: message.slice(0, 10_000),
    },
  });
}

export interface ExhaustedResearchRun {
  researchRunId: string;
  webStatus: "SUCCESS" | "PARTIAL";
}

export async function failExhaustedResearchSources(
  staleAfterMs = RESEARCH_SOURCE_STALE_AFTER_MS
): Promise<ExhaustedResearchRun[]> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - staleAfterMs);

  // Only inspect runs that still need finalization.
  const candidates = await prisma.source.findMany({
    where: {
      attemptCount: {
        gte: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
      },
      researchRun: {
        status: "RUNNING",
        webStatus: {
          in: ["SUCCESS", "PARTIAL"],
        },
      },
      OR: [
        { extractionStatus: "PENDING" },
        { extractionStatus: "FAILED" },
        {
          extractionStatus: "RUNNING",
          updatedAt: { lt: staleBefore },
        },
      ],
    },
    select: {
      id: true,
      researchRunId: true,
    },
  });

  const affectedRunIds = new Set<string>();

  for (const candidate of candidates) {
    const failed = await prisma.source.updateMany({
      where: {
        id: candidate.id,
        attemptCount: {
          gte: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
        },
        OR: [
          { extractionStatus: "PENDING" },
          { extractionStatus: "FAILED" },
          {
            extractionStatus: "RUNNING",
            updatedAt: { lt: staleBefore },
          },
        ],
      },
      data: {
        extractionStatus: "FAILED",
        lastError:
          "Maximum research extraction attempts reached. " +
          "This source was marked as failed by recovery cleanup.",
        completedAt: now,
        updatedAt: now,
      },
    });

    // Include already-FAILED sources too. A worker may have crashed
    // after marking the source failed but before finalizing its run.
    if (failed.count === 1 || failed.count === 0) {
      affectedRunIds.add(candidate.researchRunId);
    }
  }

  if (affectedRunIds.size === 0) {
    return [];
  }

  const runs = await prisma.researchRun.findMany({
    where: {
      id: {
        in: [...affectedRunIds],
      },
      status: "RUNNING",
      webStatus: {
        in: ["SUCCESS", "PARTIAL"],
      },
    },
    select: {
      id: true,
      webStatus: true,
    },
  });

  return runs.flatMap((run) => {
    if (
      run.webStatus !== "SUCCESS" &&
      run.webStatus !== "PARTIAL"
    ) {
      return [];
    }

    return [
      {
        researchRunId: run.id,
        webStatus: run.webStatus,
      },
    ];
  });
}

// -----------------------------------------------------------------------------
// Recovery scheduler support
// -----------------------------------------------------------------------------

export interface RecoverableResearchRun {
  researchRunId: string;
  input: {
    userId: string;
    messageId: string;
    query: string;
    status: "SUCCESS" | "PARTIAL" | "FAILED";
    startedAt: string;
    completedAt: string;
    sources: ResearchSourceInput[];
  };
}

export async function findRecoverableResearchRuns(
  options: {
    staleAfterMs?: number;
    cooldownMs?: number;
    limit?: number;
  } = {}
): Promise<RecoverableResearchRun[]> {
  const staleAfterMs =
    options.staleAfterMs ?? RESEARCH_SOURCE_STALE_AFTER_MS;

  const cooldownMs =
    options.cooldownMs ?? RESEARCH_RECOVERY_COOLDOWN_MS;

  const limit = options.limit ?? 50;

  const now = new Date();
  const staleBefore = new Date(now.getTime() - staleAfterMs);
  const cooldownBefore = new Date(now.getTime() - cooldownMs);

  const candidates = await prisma.researchRun.findMany({
    where: {
      webStatus: {
        in: ["SUCCESS", "PARTIAL"],
      },
      OR: [
        { recoveryScheduledAt: null },
        { recoveryScheduledAt: { lt: cooldownBefore } },
      ],
      sources: {
        some: {
          attemptCount: {
            lt: MAX_RESEARCH_EXTRACTION_ATTEMPTS,
          },
          OR: [
            { extractionStatus: "PENDING" },
            { extractionStatus: "FAILED" },
            {
              extractionStatus: "RUNNING",
              updatedAt: { lt: staleBefore },
            },
          ],
        },
      },
    },
    select: {
      id: true,
    },
    take: limit,
    orderBy: {
      createdAt: "asc",
    },
  });

  const recovered: RecoverableResearchRun[] = [];

  for (const candidate of candidates) {
    // Atomically reserve this run for recovery dispatch.
    const reservation = await prisma.researchRun.updateMany({
      where: {
        id: candidate.id,
        OR: [
          { recoveryScheduledAt: null },
          { recoveryScheduledAt: { lt: cooldownBefore } },
        ],
      },
      data: {
        recoveryScheduledAt: now,
      },
    });

    if (reservation.count !== 1) {
      continue;
    }

    const run = await prisma.researchRun.findUnique({
      where: { id: candidate.id },
      select: {
        id: true,
        query: true,
        webStatus: true,
        startedAt: true,
        createdAt: true,
        messageId: true,
        message: {
          select: {
            conversation: {
              select: {
                userId: true,
              },
            },
          },
        },
        sources: {
          orderBy: { retrievedAt: "asc" },
          select: {
            citationId: true,
            title: true,
            url: true,
            snippet: true,
            publishedAt: true,
            vendorName: true,
            sourceKind: true,
          },
        },
      },
    });

    if (!run || !run.webStatus) {
      continue;
    }

    recovered.push({
      researchRunId: run.id,
      input: {
        userId: run.message.conversation.userId,
        messageId: run.messageId,
        query: run.query,
        status: run.webStatus,
        startedAt: (run.startedAt ?? run.createdAt).toISOString(),
        completedAt: now.toISOString(),
        sources: run.sources.map((source) => ({
          citationId: source.citationId,
          title: source.title ?? source.url,
          url: source.url,
          content: source.snippet ?? "",
          publishedDate: source.publishedAt?.toISOString() ?? null,
          vendorName: source.vendorName,
          sourceKind: source.sourceKind,
        })),
      },
    });
  }

  return recovered;
}

// -----------------------------------------------------------------------------
// Research run finalization
// -----------------------------------------------------------------------------

export async function finalizeResearchRun(
  researchRunId: string,
  webStatus: "SUCCESS" | "PARTIAL" | "FAILED"
) {
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const researchRun = await tx.researchRun.findUnique({
            where: { id: researchRunId },
            select: {
              id: true,
              sources: {
                select: {
                  extractionStatus: true,
                  lastError: true,
                },
              },
            },
          });

          if (!researchRun) {
            throw new Error("Research run not found.");
          }

          const statuses = researchRun.sources.map(
            (source) => source.extractionStatus
          );

          const completedCount = statuses.filter(
            (status) => status === "COMPLETED"
          ).length;

          const failedCount = statuses.filter(
            (status) => status === "FAILED"
          ).length;

          const unfinishedCount = statuses.filter(
            (status) =>
              status === "PENDING" || status === "RUNNING"
          ).length;

          let status: ResearchStatus;

          if (webStatus === "FAILED") {
            status = "FAILED";
          } else if (unfinishedCount > 0) {
            status = "RUNNING";
          } else if (failedCount > 0) {
            status =
              completedCount > 0 ? "PARTIAL" : "FAILED";
          } else if (webStatus === "PARTIAL") {
            status = "PARTIAL";
          } else {
            status = "COMPLETED";
          }

          const errors = researchRun.sources
            .filter((source) => source.lastError)
            .map((source) => source.lastError);

          return tx.researchRun.update({
            where: { id: researchRunId },
            data: {
              status,
              completedAt:
                status === "RUNNING" ? null : new Date(),
              error:
                status === "FAILED" || status === "PARTIAL"
                  ? errors.length > 0
                    ? errors.join("\n").slice(0, 10_000)
                    : webStatus === "FAILED"
                      ? "Web research failed."
                      : null
                  : null,
            },
          });
        },
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 15_000,
          timeout: 30_000,
        }
      );
    } catch (error) {
      const isSerializationConflict =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034";

      if (!isSerializationConflict || attempt === maxAttempts) {
        throw error;
      }

      await new Promise((resolve) =>
        setTimeout(resolve, 25 * attempt)
      );
    }
  }

  throw new Error(
    "Research finalization failed after maximum retries."
  );
}
