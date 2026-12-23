import { desc, eq } from "drizzle-orm";
import type { GuardrailEventDTO } from "@/lib/types";
import { schema, type AppDb } from "@/server/db";

export type GuardrailEventType =
  | "DIET_BLOCK"
  | "ALLERGEN_BLOCK"
  | "CLOSED_BLOCK"
  | "INJECTION_DETECTED"
  | "HIGH_VALUE_GATE"
  | "CONFIRMATION_ISSUED"
  | "CONFIRMATION_REJECTED"
  | "ORDER_PLACED"
  | "ORDER_CANCELLED";

export async function recordGuardrailEvent(
  db: AppDb,
  params: {
    userId: string;
    eventType: GuardrailEventType;
    severity: "info" | "warning" | "blocked";
    toolName: string;
    targetId?: string | null;
    reason: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await db.insert(schema.guardrailEvents).values({
    userId: params.userId,
    eventType: params.eventType,
    severity: params.severity,
    toolName: params.toolName,
    targetId: params.targetId ?? null,
    reason: params.reason,
    metadata: params.metadata ?? {},
  });
}

export async function listGuardrailEvents(
  db: AppDb,
  userId: string,
  limit = 40
): Promise<GuardrailEventDTO[]> {
  const rows = await db
    .select()
    .from(schema.guardrailEvents)
    .where(eq(schema.guardrailEvents.userId, userId))
    .orderBy(desc(schema.guardrailEvents.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    eventType: row.eventType,
    severity: row.severity as "info" | "warning" | "blocked",
    toolName: row.toolName,
    targetId: row.targetId,
    reason: row.reason,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  }));
}
