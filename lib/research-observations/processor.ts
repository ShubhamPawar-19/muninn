
import type { ResearchStatus } from "@prisma/client";
import { extractResearchObservations } from "./extractor";
import {
  findExistingResearchResult,
  persistResearch,
} from "./persistence";
import type {
  PersistResearchInput,
  ResearchSourceInput,
} from "./persistence";
import type { ResearchObservationCandidate } from "./schemas";
import type { WebSearchStatus } from "@/lib/retrieval/types";

export interface ProcessResearchInput {
  userId: string;
  messageId: string;
  query: string;
  status: WebSearchStatus;
  startedAt: string;
  completedAt: string;
  sources: ResearchSourceInput[];
}

interface ExistingResearchResult {
  researchRun: { id: string };
  sourceCount: number;
  observationCount: number;
}

interface PersistedResearchResult {
  researchRun: { id: string };
  sourceCount: number;
  observationCount: number;
}

interface ResearchExtractionResult {
  observations: ResearchObservationCandidate[];
  rejectedCount: number;
  model: string;
}

export interface ProcessResearchDependencies {
  findExistingResearchResult: (
    userId: string,
    messageId: string
  ) => Promise<ExistingResearchResult | null>;

  extractResearchObservations: (source: {
    title: string;
    url: string;
    content: string;
  }) => Promise<ResearchExtractionResult>;

  persistResearch: (
    input: PersistResearchInput
  ) => Promise<PersistedResearchResult>;
}

const defaultDependencies: ProcessResearchDependencies = {
  findExistingResearchResult,
  extractResearchObservations,
  persistResearch,
};

function toResearchStatus(
  status: WebSearchStatus
): ResearchStatus | null {
  switch (status) {
    case "SUCCESS":
      return "COMPLETED";
    case "PARTIAL":
      return "PARTIAL";
    case "FAILED":
      return "FAILED";
    case "NOT_REQUESTED":
      return null;
  }
}

export async function processResearch(
  input: ProcessResearchInput,
  dependencies: ProcessResearchDependencies = defaultDependencies
) {
  const status = toResearchStatus(input.status);

  if (!status) {
    return {
      skipped: true as const,
      reason: "Web research was not requested.",
    };
  }

  // Avoid repeating LLM extraction for an already-persisted run.
  const existingResult =
    await dependencies.findExistingResearchResult(
      input.userId,
      input.messageId
    );

  if (existingResult) {
    return {
      skipped: false as const,
      alreadyProcessed: true as const,
      researchRunId: existingResult.researchRun.id,
      sourceCount: existingResult.sourceCount,
      observationCount: existingResult.observationCount,
    };
  }

  const observations: {
    sourceUrl: string;
    observations: ResearchObservationCandidate[];
  }[] = [];

  for (const source of input.sources) {
    try {
      const extraction =
        await dependencies.extractResearchObservations({
          title: source.title,
          url: source.url,
          content: source.content,
        });

      observations.push({
        sourceUrl: source.url,
        observations: extraction.observations,
      });
    } catch (error) {
      console.error(
        "Muninn: observation extraction failed:",
        {
          url: source.url,
          error,
        }
      );

      // Preserve the source even when extraction fails.
    }
  }

  const result = await dependencies.persistResearch({
    userId: input.userId,
    messageId: input.messageId,
    query: input.query,
    status,
    startedAt: new Date(input.startedAt),
    completedAt: new Date(input.completedAt),
    error:
      input.status === "FAILED"
        ? "Web research failed."
        : null,
    sources: input.sources,
    observations,
  });

  return {
    skipped: false as const,
    alreadyProcessed: false as const,
    researchRunId: result.researchRun.id,
    sourceCount: result.sourceCount,
    observationCount: result.observationCount,
  };
}
