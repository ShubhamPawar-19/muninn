
import { parseTemporalConstraint } from "./temporal";
import type {
  QueryUnderstanding,
  SearchIntent,
  RequiredSources,
} from "./types";

interface UnderstandQueryOptions {
  referenceDate: Date;
  timeZone: string;
}

const STOP_WORDS = new Set([
  "what", "when", "where", "who", "which", "why", "how",
  "did", "do", "does", "have", "has", "had",
  "i", "we", "you", "me", "my", "our", "your",
  "the", "a", "an", "is", "was", "were", "are",
  "to", "for", "of", "in", "on", "at", "about",
  "and", "or", "but", "with", "from", "by",
  "tell", "show", "find", "remember", "recall",
  "ask", "asked", "said", "discussed",
  "last", "this", "next", "ago",
]);

const ENTITY_STOP_WORDS = new Set([
  "what", "when", "where", "who", "why", "how",
  "which", "tell", "show", "find", "explain",
  "research",
]);

const TEMPORAL_PHRASES = [
  /\btoday\b/gi,
  /\byesterday\b/gi,
  /\blast week\b/gi,
  /\blast month\b/gi,
  /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,
  /\blast\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,
  /\b\d{1,2}\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+\d{4})?\b/gi,
  /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:,?\s+\d{4})?\b/gi,
];

function removeTemporalExpressions(query: string): string {
  return TEMPORAL_PHRASES.reduce(
    (result, pattern) => result.replace(pattern, " "),
    query
  );
}

function classifyIntent(
  query: string,
  hasTemporalConstraint: boolean
): SearchIntent {
  const normalized = query.toLowerCase();

  const historicalPatterns = [
    // Questions about previously chosen technologies or decisions
    /\b(?:which|what)\b.{0,100}\b(?:did i|did we)\s+(?:choose|select|pick|adopt|use|settle on|go with)\b/,

    // Questions about rejected or abandoned options
    /\bwhy\s+did\s+(?:i|we)\s+(?:reject|avoid|drop|abandon|skip|rule out)\b/,

    // Questions about the user's current project stack
    /\b(?:what|which)\b.{0,100}\b(?:am i|are we|do i|did i)\s+(?:using|use|building with|working with|developing with)\b/,
    /\bwhich products did you give me\b/,
    /\bwhich products did you recommend\b/,
    /\bwhich tools did you recommend\b/,
    /\bwhat products did you recommend\b/,
    /\bwhat tools did you recommend\b/,
    /\bwhich ones did you recommend\b/,
    /\bcompare them with\b/,
    /\bcompare (?:those|these) options\b/,
    /\bthe products you gave me\b/,
    /\bwhat did i ask\b/,
    /\bwhat did we discuss\b/,
    /\bwhat did i say\b/,
    /\bwhat did i decide\b/,
    /\bwhat did you recommend\b/,
    /\bwhat did you suggest\b/,
    /\bwhat did you tell me\b/,
    /\bwhat did you explain\b/,
    /\bwhat was your recommendation\b/,
    /\bwhat was your suggestion\b/,
    /\bdo you remember\b/,
    /\brecall\b/,
    /\bprevious conversation\b/,
    /\bconversation history\b/,
    /\bi asked you\b/,
    /\bwe shortlisted\b/,
    /\bwe selected\b/,
    /\bwe chose\b/,
    /\bwe compared\b/,
    /\byou recommended\b/,
  ];

  if (historicalPatterns.some((pattern) => pattern.test(normalized))) {
    return "HISTORICAL_RECALL";
  }

  if (hasTemporalConstraint) {
    return "TEMPORAL_LOOKUP";
  }

  const factPatterns = [
    /\bwhat is\b/,
    /\bwhat are\b/,
    /\bwhich\b/,
    /\bwho is\b/,
    /\bwhen did\b/,
    /\bhow much\b/,
    /\bhow many\b/,
  ];

  if (factPatterns.some((pattern) => pattern.test(normalized))) {
    return "FACT_LOOKUP";
  }

  return "GENERAL_SEARCH";
}

function extractSearchTerms(query: string): string[] {
  const cleaned = removeTemporalExpressions(query)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ");

  const terms = cleaned
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));

  return [...new Set(terms)];
}

function extractEntities(query: string): string[] {
  const cleaned = removeTemporalExpressions(query);

  const matches = cleaned.match(
    /\b[A-Z][a-zA-Z0-9+#.-]*(?:\s+[A-Z][a-zA-Z0-9+#.-]*)*/g
  );

  return matches
    ? [
      ...new Set(
        matches
          .map((entity) => entity.trim())
          .filter(
            (entity) =>
              !ENTITY_STOP_WORDS.has(entity.toLowerCase()) &&
              !STOP_WORDS.has(entity.toLowerCase())
          )
      ),
    ]
    : [];
}


function determineRequiredSources(
  query: string,
  intent: SearchIntent
): RequiredSources {
  const normalized = query.toLowerCase();

  const historicalReferencePatterns = [
    /\bwhat did i ask\b/,
    /\bwhat did we discuss\b/,
    /\bwhat did i say\b/,
    /\bwhat did i decide\b/,
    /\bwhat did you recommend\b/,
    /\bwhat did you suggest\b/,
    /\bwhat did you tell me\b/,
    /\bwhat did you explain\b/,
    /\bwhat was your recommendation\b/,
    /\bwhat was your suggestion\b/,
    /\bi asked you\b/,
    /\bwe shortlisted\b/,
    /\bwe selected\b/,
    /\bwe chose\b/,
    /\bwe compared\b/,
    /\byou recommended\b/,
    /\bprevious conversation\b/,
    /\bconversation history\b/,
    /\blast time\b/,
    /\bthose options\b/,
    /\bthe shortlist\b/,
  ];

  const personalMemoryPatterns = [
    /\bmy\s+(?:current\s+|previous\s+|long-term\s+)?goals?\b/,
    /\bmy\s+(?:current\s+|previous\s+)?preferences?\b/,
    /\bmy\s+(?:current\s+|previous\s+)?decisions?\b/,
    /\bwhat do you remember about me\b/,
    /\bwhat do you know about me\b/,
  ];

  const personalUpdatePatterns = [
    /^\s*i(?:'m| am| prefer| use| work| built| decided| want to)\b/i,
    /^\s*my\s+(?:goal|preference|plan|project)\s+is\b/i,
  ];

  const isPersonalUpdate = personalUpdatePatterns.some((pattern) =>
    pattern.test(query)
  );

  const currentResearchPatterns = [
    /\blatest\b/,
    /\bchanged\b/,
    /\bchange\b/,
    /\bpricing\b/,
    /\bprices?\b/,
    /\bcost\b/,
    /\bshipped\b/,
    /\bshipping\b/,
    /\breleased\b/,
    /\brelease\b/,
    /\blaunched\b/,
    /\bupdated\b/,
    /\bupdate\b/,
    /\bstill correct\b/,
    /\bsince then\b/,
    /\bwhat's new\b/,
    /\bwhat is new\b/,
  ];

  const needsConversationHistory =
    intent === "HISTORICAL_RECALL" ||
    historicalReferencePatterns.some((pattern) =>
      pattern.test(normalized)
    );

  const needsPersonalMemories =
    needsConversationHistory ||
    personalMemoryPatterns.some((pattern) =>
      pattern.test(normalized)
    );

  const needsCurrentResearch =
    currentResearchPatterns.some((pattern) =>
      pattern.test(normalized)
    );

  const isPersonalHistoryQuestion =
    needsConversationHistory ||
    personalMemoryPatterns.some((pattern) =>
      pattern.test(normalized)
    );

  const needsWeb =
    needsCurrentResearch ||
    (!isPersonalHistoryQuestion && !isPersonalUpdate);

  return {
    memories: needsPersonalMemories,
    conversations: needsConversationHistory,
    web: needsWeb,
  };
}


export function understandQuery(
  query: string,
  options: UnderstandQueryOptions
): QueryUnderstanding {
  const originalQuery = query.trim();

  if (!originalQuery) {
    throw new Error("A query is required.");
  }

  const temporalConstraint = parseTemporalConstraint(
    originalQuery,
    options
  );

  const intent = classifyIntent(
    originalQuery,
    temporalConstraint !== null
  );

  return {
    originalQuery,
    searchTerms: extractSearchTerms(originalQuery),
    entities: extractEntities(originalQuery),
    intent,
    temporalConstraint,
    requiredSources: determineRequiredSources(
      originalQuery,
      intent
    ),
  };
}
