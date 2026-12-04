
import { z } from "zod";

export const historicalObservationSchema = z.object({
  type: z.enum(["PRICE", "FEATURE", "RATING", "OTHER"]),
  value: z.string().trim().min(1).max(500),
  sourceQuote: z.string().trim().min(1).max(2000),

  // Pricing metadata. Null when unavailable or not applicable.
  planName: z.string().nullable(),
  currency: z.string().nullable(),
  billingInterval: z.string().nullable(),
  seatCount: z.number().int().positive().nullable(),
});

export const historicalEntitySchema = z.object({
  name: z.string().trim().min(1).max(150),
  sourceMessageId: z.string().min(1),
  sourceQuote: z.string().trim().min(1).max(2000),
  observations: z.array(historicalObservationSchema).max(20),
});

export const historicalEntityExtractionSchema = z.object({
  entities: z.array(historicalEntitySchema).max(20),
});

export type HistoricalObservation = z.infer<
  typeof historicalObservationSchema
>;

export type HistoricalEntity = z.infer<
  typeof historicalEntitySchema
>;

export type HistoricalEntityExtraction = z.infer<
  typeof historicalEntityExtractionSchema
>;
