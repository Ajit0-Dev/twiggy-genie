import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/server/db";
import { listGuardrailEvents } from "@/server/domain/audit";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function GET(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const db = getDb();
    const events = await listGuardrailEvents(db, user.id, 40);

    // Also surface the currently active confirmation token status for the live Safety Shield badge
    const [activeToken] = await db
      .select()
      .from(schema.confirmationTokens)
      .where(
        and(
          eq(schema.confirmationTokens.userId, user.id),
          isNull(schema.confirmationTokens.usedAt),
          isNull(schema.confirmationTokens.invalidatedReason)
        )
      )
      .orderBy(desc(schema.confirmationTokens.createdAt))
      .limit(1);

    const activeConfirmation =
      activeToken && activeToken.expiresAt.getTime() > Date.now()
        ? {
            id: activeToken.id,
            cartHashPrefix: activeToken.cartHash.slice(0, 12),
            totalAmount: activeToken.totalAmount,
            requiresHighValueAck: activeToken.requiresHighValueAck,
            expiresAt: activeToken.expiresAt.toISOString(),
          }
        : null;

    return NextResponse.json({ events, activeConfirmation });
  } catch (err) {
    return jsonError(err);
  }
}
