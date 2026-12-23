import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { previewOrder } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function POST(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const preview = await previewOrder(getDb(), user);
    return NextResponse.json({ preview });
  } catch (err) {
    return jsonError(err);
  }
}
