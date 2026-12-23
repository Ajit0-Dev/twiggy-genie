import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { getOrderById } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const order = await getOrderById(getDb(), user, id);
    return NextResponse.json({ order });
  } catch (err) {
    return jsonError(err);
  }
}
