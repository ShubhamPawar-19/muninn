
import { NextRequest, NextResponse } from "next/server";
import { llm, type ChatMessage } from "@/lib/ai";

const validRoles = ["system", "user", "assistant"];

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json();

    if (
      typeof body !== "object" ||
      body === null ||
      !("messages" in body) ||
      !Array.isArray(body.messages)
    ) {
      return NextResponse.json(
        { error: "A messages array is required." },
        { status: 400 }
      );
    }

    const messages = body.messages;

    if (messages.length === 0 || messages.length > 30) {
      return NextResponse.json(
        { error: "Provide between 1 and 30 messages." },
        { status: 400 }
      );
    }

    const validMessages = messages.every(
      (message): message is ChatMessage =>
        typeof message === "object" &&
        message !== null &&
        "role" in message &&
        "content" in message &&
        typeof message.role === "string" &&
        validRoles.includes(message.role) &&
        typeof message.content === "string" &&
        message.content.trim().length > 0 &&
        message.content.length <= 12_000
    );

    if (!validMessages) {
      return NextResponse.json(
        { error: "One or more messages are invalid." },
        { status: 400 }
      );
    }

    const result = await llm.chat({
      messages,
      temperature: 0.3,
      maxTokens: 800,
    });

    return NextResponse.json({
      message: {
        role: "assistant",
        content: result.content,
      },
      model: result.model,
    });
  } catch (error) {
    console.error("Chat API error:", error);

    return NextResponse.json(
      { error: "Unable to generate a response. Please try again." },
      { status: 502 }
    );
  }
}
