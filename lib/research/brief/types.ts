import type { ResearchDimension } from "@/lib/search/types";

export interface ResearchBrief {
    originalQuery: string;
    category: string | null;
    requestedProductCount: number | null;
    teamSize: number | null;
    requirements: string[];
    researchDimensions: ResearchDimension[];
}