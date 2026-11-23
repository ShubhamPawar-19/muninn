
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const DEV_USER_ID = "local-dev-user";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ conversationId: string }> }
) {
  try {
    const { conversationId } = await params;

    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        userId: DEV_USER_ID,
      },
      include: {
        messages: {
          orderBy: {
            createdAt: "asc",
          },
          select: {
            id: true,
            role: true,
            content: true,
            createdAt: true,
          },
        },
      },
    });

    if (!conversation) {
      return NextResponse.json(
        { error: "Conversation not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messages: conversation.messages.map((message) => ({
        ...message,
        role: message.role.toLowerCase(),
      })),
    });
  } catch (error) {
    console.error("Get conversation error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve conversation." },
      { status: 500 }
    );
  }
}
