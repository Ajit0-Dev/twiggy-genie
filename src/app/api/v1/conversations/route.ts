import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/server/db";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function GET(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const rows = await getDb()
      .select({
        id: schema.conversations.id,
        title: schema.conversations.title,
        updatedAt: schema.conversations.updatedAt,
      })
      .from(schema.conversations)
      .where(eq(schema.conversations.userId, user.id))
      .orderBy(desc(schema.conversations.updatedAt))
      .limit(20);

    return NextResponse.json({
      conversations: rows.map((r) => ({
        ...r,
        updatedAt: r.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}
