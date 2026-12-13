
import { inngest } from "./client";
import { processUserMessageMemory } from "@/lib/memory/processor";
import {
  processResearch as processResearchJob,
} from "@/lib/research-observations/processor";
import type {
  ProcessResearchInput,
} from "@/lib/research-observations/processor";
import {
  failExhaustedResearchSources,
  findRecoverableResearchRuns,
  finalizeResearchRun,
} from "@/lib/research-observations/persistence";

export const processResearch = inngest.createFunction(
  {
    id: "process-research",
    retries: 3,
    concurrency: {
      limit: 1,
      scope: "env",
      key: '"muninn-db"',
    },
    triggers: {
      event: "muninn/research.process",
    },
  },
  async ({ event, step }) => {
    return step.run("extract-and-save-research", async () => {
      return processResearchJob(event.data as ProcessResearchInput);
    });
  }
);

export const recoverResearch = inngest.createFunction(
  {
    id: "recover-research",
    retries: 2,
    concurrency: {
      limit: 1,
      scope: "env",
      key: '"muninn-db"',
    },
    triggers: {
      cron: "*/5 * * * *",
    },
  },
  async ({ step }) => {
    // 1. Mark sources that have exhausted their attempts.
    const exhaustedRuns = await step.run(
      "fail-exhausted-research-sources",
      async () => failExhaustedResearchSources()
    );

    // 2. Finalize runs affected by exhausted sources.
    const finalizedCount = await step.run(
      "finalize-exhausted-research-runs",
      async () => {
        let count = 0;

        // Finalize sequentially to protect the shared database pool.
        for (const run of exhaustedRuns) {
          await finalizeResearchRun(
            run.researchRunId,
            run.webStatus
          );

          count += 1;
        }

        return count;
      }
    );

    // 3. Discover and reserve eligible research runs.
    const recoverableRuns = await step.run(
      "find-recoverable-research-runs",
      async () => findRecoverableResearchRuns({ limit: 50 })
    );

    if (recoverableRuns.length === 0) {
      return {
        recovered: 0,
        finalized: finalizedCount,
      };
    }

    // 4. Reliably dispatch recovery events.
    const events = recoverableRuns.map(({ input }) => ({
      name: "muninn/research.process",
      data: input,
    }));

    const result = await step.sendEvent(
      "dispatch-recoverable-research",
      events
    );

    return {
      recovered: result.ids.length,
      finalized: finalizedCount,
    };
  }
);

export const processMemory = inngest.createFunction(
  {
    id: "process-memory",
    retries: 3,
    concurrency: {
      limit: 1,
      scope: "env",
      key: '"muninn-db"',
    },
    triggers: {
      event: "muninn/memory.process",
    },
  },
  async ({ event, step }) => {
    return step.run("extract-and-save-memories", async () => {
      return processUserMessageMemory({
        userId: event.data.userId,
        sourceMessageId: event.data.sourceMessageId,
      });
    });
  }
);
