export type MessageRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: MessageRole;
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  think?: boolean;
}

export interface ChatResponse {
  content: string;
  model: string;
  done: boolean;
  totalDuration?: number;
}

export interface LLMProvider {
  chat(request: ChatRequest): Promise<ChatResponse>;
}