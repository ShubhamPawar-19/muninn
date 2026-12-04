import { z } from "zod";

export const observationCategorySchema = z.enum([
  "PRICE",
  "FEATURE",
  "RELEASE",
  "LIMIT",
  "POLICY",
  "OTHER",
]);

export const researchObservationSchema = z.object({
  entity: z.string().trim().min(1).max(200),
  category: observationCategorySchema,
  attribute: z.string().trim().min(1).max(200),
  value: z.string().trim().min(1).max(2000),

  numericValue: z.number().finite().nullable(),
  currency: z.string().trim().max(20).nullable(),
  unit: z.string().trim().max(100).nullable(),
  plan: z.string().trim().max(200).nullable(),
  conditions: z.string().trim().max(1000).nullable(),

  details: z.record(z.string(), z.unknown()).nullable(),

  // Must be copied exactly from the associated web source.
  evidenceQuote: z.string().trim().min(1).max(2000),
});

export const researchObservationExtractionSchema = z.object({
  observations: z.array(researchObservationSchema).max(20),
});

export type ResearchObservationCandidate = z.infer<
  typeof researchObservationSchema
>;

export type ResearchObservationExtraction = z.infer<
  typeof researchObservationExtractionSchema
>;
