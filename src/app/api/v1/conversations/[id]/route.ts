import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/server/db";
import { DomainError } from "@/server/domain/errors";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const db = getDb();

    const [conv] = await db
      .select()
      .from(schema.conversations)
      .where(
        and(eq(schema.conversations.id, id), eq(schema.conversations.userId, user.id))
      )
      .limit(1);

    if (!conv) {
      throw new DomainError("NOT_FOUND", "Conversation not found.", 404);
    }

    const msgs = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.conversationId, conv.id))
      .orderBy(asc(schema.messages.createdAt));

    return NextResponse.json({
      conversation: {
        id: conv.id,
        title: conv.title,
        updatedAt: conv.updatedAt.toISOString(),
      },
      messages: msgs.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolCalls: m.toolCalls ?? [],
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}
