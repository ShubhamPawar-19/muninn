
import type { ChatRequest, ChatResponse, LLMProvider } from "./types";

export class GroqProvider implements LLMProvider {
  async chat(request: ChatRequest): Promise<ChatResponse> {
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      throw new Error("GROQ_API_KEY is not configured.");
    }

    const model = process.env.GROQ_MODEL ?? "openai/gpt-oss-20b";

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: request.messages,
          temperature: request.temperature,
          max_completion_tokens: request.maxTokens,
        }),
        signal: AbortSignal.timeout(60_000),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Groq API error (${response.status}): ${error}`);
    }

    const data = await response.json();

    const content = data.choices?.[0]?.message?.content;

    if (typeof content !== "string") {
      throw new Error("Groq returned an empty or invalid response.");
    }

    return {
      content,
      model: data.model ?? model,
      done: true,
    };
  }
}
