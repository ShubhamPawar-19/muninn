
import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import {
  processMemory,
  processResearch,
  recoverResearch,
} from "@/lib/inngest/functions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    processMemory,
    processResearch,
    recoverResearch,
  ],
});
