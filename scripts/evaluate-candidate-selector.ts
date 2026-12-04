
import { loadEnvConfig } from "@next/env";
import { MessageRole } from "@prisma/client";

import { GroqProvider } from "@/lib/ai/groq";
import { OllamaProvider } from "@/lib/ai/ollama";
import type { LLMProvider } from "@/lib/ai";

import {
  selectRelevantHistoricalCandidates,
} from "@/lib/conversations/retrieval/candidates-selector";

import type {
  HistoricalConversationCandidate,
} from "@/lib/conversations/retrieval/candidates";

loadEnvConfig(process.cwd());

interface EvaluationCase {
  name: string;
  query: string;
  expectedIds: string[];
  candidates: HistoricalConversationCandidate[];
}

function candidate(
  conversationId: string,
  title: string,
  messages: {
    role: MessageRole;
    content: string;
  }[]
): HistoricalConversationCandidate {
  const baseTime = new Date("2026-11-24T10:00:00.000Z");

  return {
    conversationId,
    title,
    updatedAt: baseTime,
    messages: messages.map((message, index) => ({
      id: `${conversationId}-message-${index}`,
      conversationId,
      role: message.role,
      content: message.content,
      createdAt: new Date(
        baseTime.getTime() + index * 60_000
      ),
    })),
  };
}

const evaluationCases: EvaluationCase[] = [
  {
    name: "Assistant recommendations",
    query: "Which CRM tools did you recommend?",
    expectedIds: ["crm-discussion"],
    candidates: [
      candidate("crm-discussion", "Sales CRM discussion", [
        {
          role: MessageRole.USER,
          content: "We need a CRM for our 20-person sales team.",
        },
        {
          role: MessageRole.ASSISTANT,
          content: "I recommend HubSpot and Pipedrive.",
        },
      ]),
      candidate("database-discussion", "Database architecture", [
        {
          role: MessageRole.USER,
          content: "I am comparing PostgreSQL and MongoDB.",
        },
      ]),
      candidate("job-discussion", "Developer job search", [
        {
          role: MessageRole.USER,
          content: "Help me prepare for a backend developer interview.",
        },
      ]),
    ],
  },
  {
    name: "User-confirmed decision",
    query: "Which database did I decide to use?",
    expectedIds: ["database-decision"],
    candidates: [
      candidate("database-decision", "Database selection", [
        {
          role: MessageRole.USER,
          content: "I decided to use PostgreSQL for persistent storage.",
        },
        {
          role: MessageRole.ASSISTANT,
          content: "PostgreSQL should work well for this project.",
        },
      ]),
      candidate("database-options", "Database comparison", [
        {
          role: MessageRole.ASSISTANT,
          content: "You could consider MongoDB or MySQL.",
        },
      ]),
      candidate("crm-discussion", "Sales CRM discussion", [
        {
          role: MessageRole.USER,
          content: "We need a CRM for our sales team.",
        },
      ]),
    ],
  },
  {
    name: "Historical pricing discussion",
    query: "What were we discussing about pricing?",
    expectedIds: ["pricing-discussion"],
    candidates: [
      candidate("pricing-discussion", "SaaS pricing", [
        {
          role: MessageRole.USER,
          content: "I want to compare the pricing of different CRM plans.",
        },
        {
          role: MessageRole.ASSISTANT,
          content: "We discussed monthly versus annual billing.",
        },
      ]),
      candidate("product-features", "Product features", [
        {
          role: MessageRole.USER,
          content: "How should we design the dashboard?",
        },
      ]),
      candidate("database-discussion", "Database hosting", [
        {
          role: MessageRole.USER,
          content: "I am comparing PostgreSQL hosting providers.",
        },
      ]),
    ],
  },
  {
    name: "Historical user question",
    query: "What did I ask you about PostgreSQL?",
    expectedIds: ["postgres-discussion"],
    candidates: [
      candidate("postgres-discussion", "PostgreSQL research", [
        {
          role: MessageRole.USER,
          content: "What are the best PostgreSQL hosting options?",
        },
        {
          role: MessageRole.ASSISTANT,
          content: "We can compare Neon, Supabase and Railway.",
        },
      ]),
      candidate("mysql-discussion", "MySQL research", [
        {
          role: MessageRole.USER,
          content: "How does MySQL indexing work?",
        },
      ]),
      candidate("frontend-discussion", "Frontend development", [
        {
          role: MessageRole.USER,
          content: "How do React Server Components work?",
        },
      ]),
    ],
  },
  {
    name: "Distinguishing related hiring discussions",
    query: "What did we discuss about hiring?",
    expectedIds: ["hiring-discussion"],
    candidates: [
      candidate("hiring-discussion", "Startup hiring opportunity", [
        {
          role: MessageRole.USER,
          content: "I am applying for an engineer role at a startup.",
        },
        {
          role: MessageRole.ASSISTANT,
          content: "Let's prepare your application and discuss the role.",
        },
      ]),
      candidate("job-automation", "Automated job search", [
        {
          role: MessageRole.USER,
          content: "I want to build an automated job scraping tool.",
        },
      ]),
      candidate("product-launch", "Product launch", [
        {
          role: MessageRole.USER,
          content: "How should we launch our SaaS product?",
        },
      ]),
    ],
  },
];

interface CaseResult {
  name: string;
  selected: string[];
  expected: string[];
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  durationMs: number;
  error?: string;
}

async function evaluateProvider(
  name: string,
  provider: LLMProvider
): Promise<void> {
  console.log(`\n========== ${name} ==========\n`);

  const results: CaseResult[] = [];

  for (const evaluationCase of evaluationCases) {
    const startedAt = performance.now();

    try {
      const selection = await selectRelevantHistoricalCandidates(
        evaluationCase.query,
        evaluationCase.candidates,
        provider
      );

      const selected = selection.candidates.map(
        (item) => item.conversationId
      );

      const expected = evaluationCase.expectedIds;

      const truePositives = selected.filter(
        (id) => expected.includes(id)
      ).length;

      const falsePositives = selected.filter(
        (id) => !expected.includes(id)
      ).length;

      const falseNegatives = expected.filter(
        (id) => !selected.includes(id)
      ).length;

      results.push({
        name: evaluationCase.name,
        selected,
        expected,
        truePositives,
        falsePositives,
        falseNegatives,
        durationMs: performance.now() - startedAt,
      });

      console.log(`Case: ${evaluationCase.name}`);
      console.log(`Expected: ${expected.join(", ")}`);
      console.log(`Selected: ${selected.join(", ") || "(none)"}`);
      console.log(`Model: ${selection.model}`);
      console.log("");
    } catch (error) {
      results.push({
        name: evaluationCase.name,
        selected: [],
        expected: evaluationCase.expectedIds,
        truePositives: 0,
        falsePositives: 0,
        falseNegatives: evaluationCase.expectedIds.length,
        durationMs: performance.now() - startedAt,
        error:
          error instanceof Error
            ? error.message
            : String(error),
      });

      console.error(
        `Case failed: ${evaluationCase.name}`,
        error
      );
    }
  }

  const totals = results.reduce(
    (acc, result) => ({
      tp: acc.tp + result.truePositives,
      fp: acc.fp + result.falsePositives,
      fn: acc.fn + result.falseNegatives,
    }),
    { tp: 0, fp: 0, fn: 0 }
  );

  const precision =
    totals.tp + totals.fp > 0
      ? totals.tp / (totals.tp + totals.fp)
      : 0;

  const recall =
    totals.tp + totals.fn > 0
      ? totals.tp / (totals.tp + totals.fn)
      : 0;

  const f1 =
    precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : 0;

  const averageLatency =
    results.reduce((sum, item) => sum + item.durationMs, 0) /
    results.length;

  console.log("---------- SUMMARY ----------");
  console.log(`Precision: ${(precision * 100).toFixed(1)}%`);
  console.log(`Recall: ${(recall * 100).toFixed(1)}%`);
  console.log(`F1: ${(f1 * 100).toFixed(1)}%`);
  console.log(`Average latency: ${averageLatency.toFixed(0)} ms`);
  console.log(`Failed cases: ${results.filter((r) => r.error).length}`);
}

async function main() {
  if (!process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY is not configured in .env");
  }

  await evaluateProvider("GROQ", new GroqProvider());
  await evaluateProvider("OLLAMA", new OllamaProvider());
}

main().catch((error) => {
  console.error("Evaluation failed:", error);
  process.exitCode = 1;
});
