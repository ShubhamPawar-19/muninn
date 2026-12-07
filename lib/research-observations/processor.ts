
import type {
  ResearchExtractionStatus,
  ResearchStatus,
} from "@prisma/client";

import {
  claimResearchSource,
  completeResearchSource,
  failResearchSource,
  finalizeResearchRun,
  getOrCreateResearchRun,
} from "./persistence";

import type { PrepareResearchInput } from "./persistence";

import { extractResearchObservations } from "./extractor";
import type { ResearchObservationCandidate } from "./schemas";
import type { WebSearchStatus } from "@/lib/retrieval/types";
import type { ResearchSourceKind } from "@/lib/search/types";

export interface ProcessResearchInput {
  userId: string;
  messageId: string;
  query: string;
  status: WebSearchStatus;
  startedAt: string;
  completedAt: string;
  sources: PrepareResearchInput["sources"];
}

interface PreparedSource {
  id: string;
  title: string | null;
  url: string;
  snippet: string | null;
  vendorName: string | null;
  sourceKind: ResearchSourceKind;
  extractionStatus: ResearchExtractionStatus;
  _count: {
    observations: number;
  };
}

interface PreparedResearch {
  researchRun: {
    id: string;
  };
  sources: PreparedSource[];
}

interface SourceClaim {
  source: {
    id: string;
    title: string | null;
    url: string;
    snippet: string | null;
    vendorName: string | null;
    sourceKind: ResearchSourceKind;
    extractionStatus: ResearchExtractionStatus;
  };
  claimToken: Date;
}

interface SourceCompletionResult {
  sourceId: string;
  observationCount: number;
}

export interface ProcessResearchDependencies {
  getOrCreateResearchRun: (
    input: PrepareResearchInput
  ) => Promise<PreparedResearch>;

  claimResearchSource: (
    sourceId: string
  ) => Promise<SourceClaim | null>;

  extractResearchObservations: (source: {
    title: string;
    url: string;
    content: string;
    vendorName: string | null;
    sourceKind: ResearchSourceKind;
  }) => Promise<{
    observations: ResearchObservationCandidate[];
    rejectedCount: number;
    model: string;
  }>;

  completeResearchSource: (
    userId: string,
    sourceId: string,
    claimToken: Date,
    observations: ResearchObservationCandidate[]
  ) => Promise<SourceCompletionResult>;

  failResearchSource: (
    sourceId: string,
    claimToken: Date,
    error: unknown
  ) => Promise<{ count: number }>;

  finalizeResearchRun: (
    researchRunId: string,
    webStatus: "SUCCESS" | "PARTIAL" | "FAILED"
  ) => Promise<{ status: ResearchStatus }>;
}

const defaultDependencies: ProcessResearchDependencies = {
  getOrCreateResearchRun,
  claimResearchSource,
  extractResearchObservations,
  completeResearchSource,
  failResearchSource,
  finalizeResearchRun,
};

export async function processResearch(
  input: ProcessResearchInput,
  dependencies: ProcessResearchDependencies = defaultDependencies
) {
  if (input.status === "NOT_REQUESTED") {
    return {
      skipped: true as const,
      reason: "Web research was not requested.",
    };
  }

  // 1. Create or recover the research run and persist its sources.
  const prepared = await dependencies.getOrCreateResearchRun({
    userId: input.userId,
    messageId: input.messageId,
    query: input.query,
    startedAt: new Date(input.startedAt),
    webStatus: input.status,
    sources: input.sources,
  });

  const observationCounts = new Map(
    prepared.sources.map((source) => [
      source.id,
      source._count.observations,
    ])
  );

  let observationCount = prepared.sources.reduce(
    (total, source) => total + source._count.observations,
    0
  );

  const failedSources: string[] = [];
  const skippedSources: string[] = [];

  // 2. Process each source independently.
  for (const source of prepared.sources) {
    // Completed sources are immutable for this processing attempt.
    if (source.extractionStatus === "COMPLETED") {
      skippedSources.push(source.url);
      continue;
    }

    // 3. Claim the source. Only one worker should own it.
    const claim = await dependencies.claimResearchSource(
      source.id
    );

    if (!claim) {
      // Another worker may be processing it, or it may have
      // completed between preparation and claiming.
      skippedSources.push(source.url);
      continue;
    }

    try {
      // 4. Only likely vendor-owned sources with an attributed
      // vendor are eligible for historical observations.
      //
      // Discovery and unverified sources remain available as
      // chat evidence, but are not persisted as authoritative
      // historical product observations.
      const isEligibleForExtraction =
        claim.source.sourceKind === "LIKELY_VENDOR_OWNED" &&
        claim.source.vendorName !== null &&
        claim.source.vendorName.trim().length > 0;

      if (!isEligibleForExtraction) {
        const completion =
          await dependencies.completeResearchSource(
            input.userId,
            claim.source.id,
            claim.claimToken,
            []
          );

        const previousCount =
          observationCounts.get(claim.source.id) ?? 0;

        observationCount +=
          completion.observationCount - previousCount;

        observationCounts.set(
          claim.source.id,
          completion.observationCount
        );

        skippedSources.push(claim.source.url);
        continue;
      }

      // 5. Extract structured observations with source provenance.
      const extraction =
        await dependencies.extractResearchObservations({
          title: claim.source.title ?? claim.source.url,
          url: claim.source.url,
          content: claim.source.snippet ?? "",
          vendorName: claim.source.vendorName,
          sourceKind: claim.source.sourceKind,
        });

      // 6. Validate and save observations transactionally.
      const completion =
        await dependencies.completeResearchSource(
          input.userId,
          claim.source.id,
          claim.claimToken,
          extraction.observations
        );

      const previousCount =
        observationCounts.get(claim.source.id) ?? 0;

      observationCount +=
        completion.observationCount - previousCount;

      observationCounts.set(
        claim.source.id,
        completion.observationCount
      );
    } catch (error) {
      console.error(
        "Muninn: observation extraction failed:",
        {
          url: claim.source.url,
          vendorName: claim.source.vendorName,
          sourceKind: claim.source.sourceKind,
          error,
        }
      );

      // 7. Persist failure only if this worker still owns the claim.
      const failure = await dependencies.failResearchSource(
        claim.source.id,
        claim.claimToken,
        error
      );

      if (failure.count === 1) {
        failedSources.push(claim.source.url);
      }
    }
  }

  // 8. Calculate the overall research-run status.
  const researchRun = await dependencies.finalizeResearchRun(
    prepared.researchRun.id,
    input.status
  );

  // 9. Throw so Inngest retries failed extractions.
  // Successfully processed sources remain COMPLETED and will
  // be skipped on the next attempt.
  if (failedSources.length > 0) {
    throw new Error(
      `Research extraction failed for ${failedSources.length} source(s): ` +
        failedSources.join(", ")
    );
  }

  return {
    skipped: false as const,
    alreadyProcessed: false as const,
    researchRunId: prepared.researchRun.id,
    status: researchRun.status,
    sourceCount: prepared.sources.length,
    observationCount,
    skippedSources,
  };
}
