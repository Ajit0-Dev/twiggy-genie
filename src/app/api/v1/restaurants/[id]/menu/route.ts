import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { getRestaurantMenu } from "@/server/domain/restaurants";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);

    const num = (key: string) => {
      const v = searchParams.get(key);
      if (!v) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const result = await getRestaurantMenu(getDb(), user, {
      restaurantId: id,
      vegType: searchParams.get("vegType") ?? searchParams.get("veg_type") ?? undefined,
      jainOnly: searchParams.get("jain") === "true" || searchParams.get("jain_only") === "true",
      maxPrice: num("maxPrice") ?? num("max_price"),
      minSpice: num("minSpice") ?? num("min_spice"),
      maxSpice: num("maxSpice") ?? num("max_spice"),
      query: searchParams.get("q") ?? undefined,
      includeUnsafe: searchParams.get("includeUnsafe") === "true",
    });

    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
