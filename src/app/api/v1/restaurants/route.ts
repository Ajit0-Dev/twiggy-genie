import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { searchRestaurants } from "@/server/domain/restaurants";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export async function GET(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { searchParams } = new URL(req.url);

    const num = (key: string) => {
      const v = searchParams.get(key);
      if (!v) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const result = await searchRestaurants(getDb(), user, {
      city: searchParams.get("city") ?? undefined,
      cuisine: searchParams.get("cuisine") ?? undefined,
      query: searchParams.get("q") ?? searchParams.get("query") ?? undefined,
      minRating: num("minRating") ?? num("min_rating"),
      maxPriceBand: num("maxPriceBand") ?? num("max_price_band"),
      maxEtaMinutes: num("maxEta") ?? num("max_eta_minutes"),
      openOnly: searchParams.get("openOnly") === "true" || searchParams.get("open_only") === "true",
      vegOnly: searchParams.get("veg") === "true" || searchParams.get("vegOnly") === "true",
      jainOnly: searchParams.get("jain") === "true" || searchParams.get("jainOnly") === "true",
      maxPrice: num("maxPrice") ?? num("max_price"),
      minSpice: num("minSpice") ?? num("min_spice"),
      limit: num("limit"),
    });

    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
