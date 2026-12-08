
import type { ChatRequest, ChatResponse, LLMProvider } from "./types";

const GROQ_API_URL =
  "https://api.groq.com/openai/v1/chat/completions";

const WINDOW_MS = 60_000;
const DEFAULT_TPM_LIMIT = 6_500;
const MAX_RETRIES = 3;

interface TokenReservation {
  createdAt: number;
  tokens: number;
}

// Shared by every GroqProvider instance in this Node.js process.
const tokenReservations: TokenReservation[] = [];

function getTpmLimit(): number {
  const configured = Number(process.env.GROQ_TPM_LIMIT);

  if (!Number.isFinite(configured) || configured <= 0) {
    return DEFAULT_TPM_LIMIT;
  }

  return Math.floor(configured);
}

function estimateTokens(request: ChatRequest): number {
  const promptCharacters = request.messages.reduce(
    (total, message) => total + message.content.length,
    0
  );

  // Conservative approximation, not an exact tokenizer.
  const estimatedPromptTokens = Math.ceil(promptCharacters / 3);

  const completionTokens = request.maxTokens ?? 1024;

  return estimatedPromptTokens + completionTokens;
}

function pruneReservations(now: number): void {
  while (
    tokenReservations.length > 0 &&
    now - tokenReservations[0].createdAt >= WINDOW_MS
  ) {
    tokenReservations.shift();
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function reserveTokens(
  estimatedTokens: number
): Promise<TokenReservation> {
  const limit = getTpmLimit();

  if (estimatedTokens > limit) {
    throw new Error(
      `Groq request requires approximately ${estimatedTokens} tokens, ` +
        `exceeding the configured TPM budget of ${limit}. ` +
        `Reduce prompt size or maxTokens.`
    );
  }

  while (true) {
    const now = Date.now();

    pruneReservations(now);

    const usedTokens = tokenReservations.reduce(
      (total, reservation) => total + reservation.tokens,
      0
    );

    if (usedTokens + estimatedTokens <= limit) {
      const reservation: TokenReservation = {
        createdAt: now,
        tokens: estimatedTokens,
      };

      tokenReservations.push(reservation);

      return reservation;
    }

    const oldest = tokenReservations[0];

    if (!oldest) {
      await wait(1_000);
      continue;
    }

    const waitTime = Math.max(
      250,
      oldest.createdAt + WINDOW_MS - now + 100
    );

    console.log(
      `Muninn: Groq TPM budget reached. Waiting ${Math.ceil(
        waitTime / 1000
      )}s before retrying request.`
    );

    await wait(waitTime);
  }
}

function parseRetryDelay(response: Response): number | null {
  const retryAfter = response.headers.get("retry-after");

  if (retryAfter) {
    const seconds = Number(retryAfter);

    if (Number.isFinite(seconds) && seconds >= 0) {
      return seconds * 1000;
    }

    const date = Date.parse(retryAfter);

    if (!Number.isNaN(date)) {
      return Math.max(0, date - Date.now());
    }
  }

  const tokenReset = response.headers.get(
    "x-ratelimit-reset-tokens"
  );

  if (tokenReset) {
    const match = tokenReset.match(/^(\d+(?:\.\d+)?)(ms|s|m)?$/i);

    if (match) {
      const value = Number(match[1]);
      const unit = match[2]?.toLowerCase();

      if (unit === "ms") return value;
      if (unit === "m") return value * 60_000;

      return value * 1000;
    }
  }

  return null;
}

async function readError(response: Response): Promise<string> {
  return response.text();
}

export class GroqProvider implements LLMProvider {
  async chat(request: ChatRequest): Promise<ChatResponse> {
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      throw new Error("GROQ_API_KEY is not configured.");
    }

    const model = process.env.GROQ_MODEL ?? "openai/gpt-oss-20b";

    const isGptOss =
      model === "openai/gpt-oss-20b" ||
      model === "openai/gpt-oss-120b";

    const estimatedTokens = estimateTokens(request);

    const reservation = await reserveTokens(estimatedTokens);

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      let response: Response;

      try {
        response = await fetch(GROQ_API_URL, {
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
            ...(isGptOss
              ? {
                  reasoning_effort: "low",
                  include_reasoning: false,
                }
              : {}),
          }),
          signal: AbortSignal.timeout(60_000),
        });
      } catch (error) {
        // Network failures are not automatically retried here.
        throw error;
      }

      if (response.status === 429) {
        const error = await readError(response);

        if (attempt === MAX_RETRIES) {
          throw new Error(
            `Groq rate limit exceeded after ${MAX_RETRIES} retries: ${error}`
          );
        }

        const retryDelay = parseRetryDelay(response);

        const exponentialDelay = Math.min(
          2_000 * 2 ** attempt,
          30_000
        );

        const delay = Math.max(
          retryDelay ?? 0,
          exponentialDelay
        );

        console.warn(
          `Muninn: Groq returned 429. Retry ${attempt + 1}/${MAX_RETRIES} ` +
            `in ${Math.ceil(delay / 1000)}s.`
        );

        await wait(delay);

        continue;
      }

      if (!response.ok) {
        const error = await response.text();

        throw new Error(
          `Groq API error (${response.status}): ${error}`
        );
      }

      const data = await response.json();

      const choice = data.choices?.[0];
      const content = choice?.message?.content;

      const actualTokens = data.usage?.total_tokens;

      if (
        typeof actualTokens === "number" &&
        Number.isFinite(actualTokens) &&
        actualTokens >= 0
      ) {
        // Correct the estimate using Groq's reported usage.
        reservation.tokens = actualTokens;
      }

      if (typeof content !== "string" || !content.trim()) {
        console.error("Groq returned an empty response:", {
          model: data.model ?? model,
          finishReason: choice?.finish_reason,
          usage: data.usage,
        });

        throw new Error(
          "Groq returned an empty or invalid response."
        );
      }

      return {
        content,
        model: data.model ?? model,
        done: true,
      };
    }

    throw new Error("Groq request exhausted its retry attempts.");
  }
}
