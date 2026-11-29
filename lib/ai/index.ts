import type { LLMProvider } from "./types";
import { OllamaProvider } from "./ollama";
import { GroqProvider } from "./groq";

function createProvider(provider: string): LLMProvider {
  switch (provider) {
    case "ollama":
      return new OllamaProvider();

    case "groq":
      return new GroqProvider();

    default:
      throw new Error(`Unsupported LLM provider: ${provider}`);
  }
}

export const llm = createProvider(
  process.env.LLM_PROVIDER ?? "ollama"
);

export const memoryLlm = createProvider(
  process.env.MEMORY_LLM_PROVIDER ??
    process.env.LLM_PROVIDER ??
    "ollama"
);

export type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  LLMProvider,
} from "./types";