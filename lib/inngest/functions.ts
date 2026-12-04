
import { inngest } from "./client";
import { processUserMessageMemory } from "@/lib/memory/processor";
import { processResearch as processResearchJob } from "@/lib/research-observations/processor";
import type { ProcessResearchInput } from "@/lib/research-observations/processor";

export const processResearch = inngest.createFunction(
  {
    id: "process-research",
    retries: 3,
    triggers: {
      event: "muninn/research.process",
    },
  },
  async ({ event, step }) => {
    return step.run("extract-and-save-research", async () => {
      return processResearchJob(
        event.data as ProcessResearchInput
      );
    });
  }
);

export const processMemory = inngest.createFunction(
  {
    id: "process-memory",
    retries: 3,
    triggers: {
      event: "muninn/memory.process",
    },
  },
  async ({ event, step }) => {
    const result = await step.run("extract-and-save-memories", async () => {
      return processUserMessageMemory({
        userId: event.data.userId,
        sourceMessageId: event.data.sourceMessageId,
      });
    });

    return result;
  }
);
