
import type {
  ChatRequest,
  ChatResponse,
  LLMProvider,
} from "./types";

interface OllamaChatResponse {
  model: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean;
  total_duration?: number;
}

export class OllamaProvider implements LLMProvider {
  private readonly baseUrl: string;
  private readonly model: string;

  constructor() {
    this.baseUrl = (
      process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"
    ).replace(/\/+$/, "");

    this.model = process.env.OLLAMA_MODEL ?? "qwen3:1.7b";
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const options: {
      temperature?: number;
      num_predict?: number;
    } = {};

    if (request.temperature !== undefined) {
      options.temperature = request.temperature;
    }

    if (request.maxTokens !== undefined) {
      options.num_predict = request.maxTokens;
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        messages: request.messages,
        stream: false,
        ...(request.think !== undefined
          ? { think: request.think }
          : {}),
        ...(Object.keys(options).length > 0 ? { options } : {}),
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!response.ok) {
      const errorBody = await response.text();

      throw new Error(
        `Ollama API error (${response.status}): ${errorBody}`
      );
    }

    const data = (await response.json()) as OllamaChatResponse;

    if (typeof data.message?.content !== "string") {
      throw new Error("Ollama returned an invalid chat response.");
    }

    return {
      content: data.message.content,
      model: data.model,
      done: data.done,
      totalDuration: data.total_duration,
    };
  }
}
