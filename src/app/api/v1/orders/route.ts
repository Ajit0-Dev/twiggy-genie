import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { listOrders, placeOrder } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

const placeOrderSchema = z.object({
  confirmationId: z.string().min(1),
  confirmHighValue: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const orders = await listOrders(getDb(), user, 25);
    return NextResponse.json({ orders });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const body = await req.json();
    const parsed = placeOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "confirmationId from preview_order is required.",
          },
        },
        { status: 400 }
      );
    }

    const order = await placeOrder(getDb(), user, parsed.data);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
