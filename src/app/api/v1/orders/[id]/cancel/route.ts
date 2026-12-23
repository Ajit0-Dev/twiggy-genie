import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { cancelOrder } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

const cancelSchema = z.object({
  reason: z.string().max(200).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const raw = await req.json().catch(() => ({}));
    const parsed = cancelSchema.safeParse(raw);
    const order = await cancelOrder(
      getDb(),
      user,
      id,
      parsed.success ? parsed.data.reason : undefined
    );
    return NextResponse.json({ order });
  } catch (err) {
    return jsonError(err);
  }
}
