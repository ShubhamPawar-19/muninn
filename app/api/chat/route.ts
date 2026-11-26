
import { NextRequest, NextResponse } from "next/server";
import { MessageRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { llm, type ChatMessage } from "@/lib/ai";
import { inngest } from "@/lib/inngest/client";

const DEV_USER_ID = "local-dev-user";

const SYSTEM_PROMPT = `
You are Muninn, a careful AI research assistant.
Be conversational, accurate, and honest about uncertainty.
Never invent facts or claim to have searched the web when you have not.
`;

export async function POST(request: NextRequest) {
  try {
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      !("message" in body) ||
      typeof body.message !== "string" ||
      body.message.trim().length === 0 ||
      body.message.length > 12_000
    ) {
      return NextResponse.json(
        { error: "A valid message is required." },
        { status: 400 }
      );
    }

    if (
      "conversationId" in body &&
      body.conversationId !== undefined &&
      body.conversationId !== null &&
      (typeof body.conversationId !== "string" ||
        body.conversationId.trim().length === 0)
    ) {
      return NextResponse.json(
        { error: "Invalid conversation ID." },
        { status: 400 }
      );
    }

    const message = body.message.trim();

    const conversationId =
      "conversationId" in body &&
      typeof body.conversationId === "string"
        ? body.conversationId
        : undefined;

    // Temporary local development user.
    const user = await prisma.user.upsert({
      where: { id: DEV_USER_ID },
      update: {},
      create: { id: DEV_USER_ID },
    });

    // Find an existing conversation or create a new one.
    let conversation;

    if (conversationId) {
      conversation = await prisma.conversation.findFirst({
        where: {
          id: conversationId,
          userId: user.id,
        },
      });

      if (!conversation) {
        return NextResponse.json(
          { error: "Conversation not found." },
          { status: 404 }
        );
      }
    } else {
      conversation = await prisma.conversation.create({
        data: {
          title: message.slice(0, 60),
          userId: user.id,
        },
      });
    }

    // Persist the user's new message.
    const userMessage = await prisma.message.create({
      data: {
        role: MessageRole.USER,
        content: message,
        conversationId: conversation.id,
      },
    });

    // Load the latest 20 user and assistant messages.
    const previousMessages = await prisma.message.findMany({
      where: {
        conversationId: conversation.id,
        role: {
          in: [MessageRole.USER, MessageRole.ASSISTANT],
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 20,
    });

    // Convert database messages into the LLM message format.
    const history: ChatMessage[] = previousMessages
      .reverse()
      .map((item) => ({
        role: item.role === MessageRole.USER ? "user" : "assistant",
        content: item.content,
      }));

    // Keep system instructions controlled by the server.
    const result = await llm.chat({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...history,
      ],
      temperature: 0.3,
      maxTokens: 800,
    });

    // Persist the assistant's response.
    await prisma.message.create({
      data: {
        role: MessageRole.ASSISTANT,
        content: result.content,
        conversationId: conversation.id,
      },
    });

    // Update conversation activity timestamp.
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { updatedAt: new Date() },
    });

    // Dispatch memory processing to Inngest.
    try {
      const { ids } = await inngest.send({
        id: `memory-${userMessage.id}`,
        name: "muninn/memory.process",
        data: {
          userId: user.id,
          sourceMessageId: userMessage.id,
        },
      });

      console.log("Muninn: memory job dispatched:", ids);
    } catch (error) {
      // Event dispatch failure must not break chat responses.
      console.error("Muninn: failed to dispatch memory job:", error);
    }

    return NextResponse.json({
      conversationId: conversation.id,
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
      { status: 500 }
    );
  }
}
