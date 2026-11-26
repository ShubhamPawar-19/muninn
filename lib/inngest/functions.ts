
import { inngest } from "./client";
import { processUserMessageMemory } from "@/lib/memory/processor";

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
