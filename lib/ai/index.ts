
import type { LLMProvider } from "./types";
import { OllamaProvider } from "./ollama";
import { GroqProvider } from "./groq";

function createProvider(): LLMProvider {
  const provider = process.env.LLM_PROVIDER ?? "ollama";

  switch (provider) {
    case "ollama":
      return new OllamaProvider();

    case "groq":
      return new GroqProvider();

    default:
      throw new Error(`Unsupported LLM provider: ${provider}`);
  }
}

export const llm = createProvider();

export type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  LLMProvider,
} from "./types";
