import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { addToCart, clearCart, getCart } from "@/server/domain/cart";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

const addCartSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["add", "set"]).optional().default("add"),
  replaceCart: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const cart = await getCart(getDb(), user);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const body = await req.json();
    const parsed = addCartSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid cart update.", details: parsed.error.flatten() } },
        { status: 400 }
      );
    }

    const cart = await addToCart(getDb(), user, parsed.data);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const cart = await clearCart(getDb(), user);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}
