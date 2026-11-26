
import { z } from "zod";

// These values must match the Prisma MemoryType enum.
export const memoryTypeSchema = z.enum([
  "FACT",
  "EVENT",
  "DECISION",
  "PREFERENCE",
  "GOAL",
]);

export const memoryCandidateSchema = z.object({
  type: memoryTypeSchema,

  // A clear, standalone statement of what should be remembered.
  content: z.string().trim().min(1).max(1000),

  // Must be an exact excerpt from the original user message.
  sourceQuote: z.string().trim().min(1).max(2000),

  // Preserve the user's original temporal expression.
  temporalText: z.string().trim().max(200).nullable(),

  // ISO date/time strings, or null when the date is unknown.
  occurredAt: z.string().datetime().nullable(),
  validFrom: z.string().datetime().nullable(),
  validTo: z.string().datetime().nullable(),

  // Model estimate, not a guarantee of correctness.
  confidence: z.number().min(0).max(1),
});

export const memoryExtractionSchema = z.object({
  memories: z.array(memoryCandidateSchema).max(10),
});

export type MemoryCandidate = z.infer<
  typeof memoryCandidateSchema
>;

export type MemoryExtraction = z.infer<
  typeof memoryExtractionSchema
>;
