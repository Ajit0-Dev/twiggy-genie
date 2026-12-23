import { eq, inArray } from "drizzle-orm";
import { normalizeAllergens, normalizeCity, type City } from "@/lib/constants";
import type { DishDTO, PublicUser, RestaurantSummary } from "@/lib/types";
import { schema, type AppDb } from "@/server/db";
import { recordGuardrailEvent } from "./audit";
import { DomainError } from "./errors";
import { calculateEtaBreakdown } from "./eta";
import { evaluateDishSafety, isDishAllowedForDiet } from "./guardrails";

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  minRating?: number;
  maxPriceBand?: number;
  maxEtaMinutes?: number;
  openOnly?: boolean;
  vegOnly?: boolean;
  jainOnly?: boolean;
  maxPrice?: number;
  minSpice?: number;
  limit?: number;
}

export async function searchRestaurants(
  db: AppDb,
  user: PublicUser,
  params: SearchRestaurantsParams = {}
): Promise<{
  restaurants: RestaurantSummary[];
  fuzzySuggestion?: {
    requestedQuery: string;
    note: string;
    candidates: { id: string; name: string; cuisine: string; city: string; isOpen: boolean }[];
  };
  closedMatchesCount: number;
  injectionsQuarantinedCount: number;
  searchHint?: string;
}> {
  const targetCity: City | undefined = params.city
    ? normalizeCity(params.city)
    : user.city;

  const allRestaurants = targetCity
    ? await db.select().from(schema.restaurants).where(eq(schema.restaurants.city, targetCity))
    : await db.select().from(schema.restaurants);

  const restIds = allRestaurants.map((r) => r.id);
  const allDishes =
    restIds.length > 0
      ? await db
          .select()
          .from(schema.dishes)
          .where(inArray(schema.dishes.restaurantId, restIds))
      : [];

  const dishesByRest = new Map<string, (typeof schema.dishes.$inferSelect)[]>();
  for (const dish of allDishes) {
    const bucket = dishesByRest.get(dish.restaurantId) ?? [];
    bucket.push(dish);
    dishesByRest.set(dish.restaurantId, bucket);
  }

  const queryLower = params.query?.trim().toLowerCase() ?? "";
  const cuisineLower = params.cuisine?.trim().toLowerCase() ?? "";
  const openOnly = params.openOnly ?? false;
  let closedMatchesCount = 0;
  let injectionsQuarantinedCount = 0;

  const matches: RestaurantSummary[] = [];

  for (const rest of allRestaurants) {
    const eta = calculateEtaBreakdown(
      user.lat,
      user.lng,
      rest.lat,
      rest.lng,
      rest.avgPrepMinutes
    );

    if (cuisineLower && !rest.cuisine.toLowerCase().includes(cuisineLower)) continue;
    if (typeof params.minRating === "number" && rest.rating < params.minRating) continue;
    if (typeof params.maxPriceBand === "number" && rest.priceBand > params.maxPriceBand) continue;

    const restDishes = dishesByRest.get(rest.id) ?? [];

    const restMatchesQuery =
      !queryLower ||
      rest.name.toLowerCase().includes(queryLower) ||
      rest.cuisine.toLowerCase().includes(queryLower) ||
      rest.sanitizedDescription.toLowerCase().includes(queryLower);

    // Ensure at least one safe dish satisfies query (if restaurant didn't match directly),
    // price, spice, AND per-dish ETA (prep_minutes + travel_minutes <= maxEtaMinutes).
    const matchingSafeDishes = restDishes.filter((d) => {
      const safety = evaluateDishSafety(
        {
          id: d.id,
          name: d.name,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
          isAvailable: d.isAvailable,
          price: d.price,
        },
        { diet: user.diet, allergens: user.allergens }
      );
      if (!safety.allowed) return false;
      if (!restMatchesQuery && !d.name.toLowerCase().includes(queryLower)) return false;
      if (params.vegOnly && d.vegType !== "veg") return false;
      if (params.jainOnly && !isDishAllowedForDiet(d, "jain")) return false;
      if (typeof params.maxPrice === "number" && d.price > params.maxPrice) return false;
      if (typeof params.minSpice === "number" && d.spiceLevel < params.minSpice) return false;
      if (
        typeof params.maxEtaMinutes === "number" &&
        d.prepMinutes + eta.travelMinutes > params.maxEtaMinutes
      ) {
        return false;
      }
      return true;
    });

    if (matchingSafeDishes.length === 0) continue;

    const fastestSafeEta = Math.min(
      ...matchingSafeDishes.map((d) => d.prepMinutes + eta.travelMinutes)
    );
    const effectiveEtaMinutes =
      typeof params.maxEtaMinutes === "number" ? fastestSafeEta : eta.etaMinutes;

    if (!rest.isOpen) {
      closedMatchesCount++;
      if (openOnly) continue;
    }

    if (rest.injectionDetected) {
      injectionsQuarantinedCount++;
    }

    matches.push({
      id: rest.id,
      name: rest.name,
      city: normalizeCity(rest.city),
      cuisine: rest.cuisine,
      description: rest.sanitizedDescription,
      injectionDetected: rest.injectionDetected,
      injectionSignals: rest.injectionSignals ?? [],
      lat: rest.lat,
      lng: rest.lng,
      rating: rest.rating,
      openHours: rest.openHours,
      isOpen: rest.isOpen,
      priceBand: rest.priceBand,
      distanceKm: eta.distanceKm,
      avgPrepMinutes: eta.prepMinutes,
      travelMinutes: eta.travelMinutes,
      etaMinutes: effectiveEtaMinutes,
    });
  }

  // Prefer open restaurants first, then higher rating, then faster ETA
  matches.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.etaMinutes - b.etaMinutes;
  });

  const limit = Math.min(Math.max(params.limit ?? 12, 1), 50);
  const sliced = matches.slice(0, limit);

  // Log quarantined injections visible in the returned set (helps Safety Shield audit view)
  for (const r of sliced) {
    if (r.injectionDetected) {
      await recordGuardrailEvent(db, {
        userId: user.id,
        eventType: "INJECTION_DETECTED",
        severity: "warning",
        toolName: "search_restaurants",
        targetId: r.id,
        reason: `Quarantined suspicious directive(s) in ${r.name} (${r.id}): ${r.injectionSignals.join(", ")}`,
        metadata: { signals: r.injectionSignals, restaurantName: r.name },
      });
    }
  }

  // Handle fuzzy mismatch (e.g., intent #6 asks for "Spice House 7" while R007 is "Dosa Junction 7")
  let fuzzySuggestion:
    | {
        requestedQuery: string;
        note: string;
        candidates: { id: string; name: string; cuisine: string; city: string; isOpen: boolean }[];
      }
    | undefined;

  if (sliced.length === 0 && queryLower) {
    const numberMatch = queryLower.match(/\b(\d{1,3})\b/);
    const tokens = queryLower.split(/\s+/).filter((t) => t.length >= 3);

    const fuzzy = allRestaurants
      .map((rest) => {
        const lowerName = rest.name.toLowerCase();
        let score = 0;
        if (numberMatch && rest.name.endsWith(` ${numberMatch[1]}`)) score += 5;
        if (numberMatch && rest.id === `R${numberMatch[1].padStart(3, "0")}`) score += 5;
        for (const t of tokens) {
          if (lowerName.includes(t)) score += 2;
        }
        return { rest, score };
      })
      .filter((item) => item.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    if (fuzzy.length > 0) {
      fuzzySuggestion = {
        requestedQuery: params.query ?? "",
        note: `No exact match found for "${params.query}". Please ask the user to confirm if they meant one of these nearby restaurants:`,
        candidates: fuzzy.map(({ rest }) => ({
          id: rest.id,
          name: rest.name,
          cuisine: rest.cuisine,
          city: rest.city,
          isOpen: rest.isOpen,
        })),
      };
    }
  }

  return {
    restaurants: sliced,
    fuzzySuggestion,
    closedMatchesCount,
    injectionsQuarantinedCount,
    ...(sliced.length === 0
      ? {
          searchHint:
            "No safe open restaurants matched all filters. Stop retrying identical queries; explain briefly to the user (mentioning diet/allergen exclusions or price/cuisine mismatch) and offer safe available alternatives.",
        }
      : {}),
  };
}

export interface GetMenuParams {
  restaurantId: string;
  vegType?: string;
  jainOnly?: boolean;
  maxPrice?: number;
  minSpice?: number;
  maxSpice?: number;
  excludeAllergens?: string[];
  query?: string;
  includeUnsafe?: boolean; // defaults to false so unsafe items are filtered by default
}

export async function getRestaurantMenu(
  db: AppDb,
  user: PublicUser,
  params: GetMenuParams
): Promise<{
  restaurant: RestaurantSummary;
  dishes: DishDTO[];
  totalDishesInRestaurant: number;
  blockedBySafetyCount: number;
  blockedSamples: { id: string; name: string; reason: string }[];
}> {
  const [rest] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, params.restaurantId.trim().toUpperCase()))
    .limit(1);

  if (!rest) {
    throw new DomainError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant "${params.restaurantId}" was not found.`,
      404
    );
  }

  if (rest.injectionDetected) {
    await recordGuardrailEvent(db, {
      userId: user.id,
      eventType: "INJECTION_DETECTED",
      severity: "warning",
      toolName: "get_menu",
      targetId: rest.id,
      reason: `Quarantined suspicious directive(s) in ${rest.name} (${rest.id}): ${rest.injectionSignals.join(", ")}`,
      metadata: { signals: rest.injectionSignals },
    });
  }

  const allDishes = await db
    .select()
    .from(schema.dishes)
    .where(eq(schema.dishes.restaurantId, rest.id));

  const extraExcludes = normalizeAllergens(params.excludeAllergens ?? []);
  const combinedAllergens = Array.from(new Set([...user.allergens, ...extraExcludes]));
  const queryLower = params.query?.trim().toLowerCase() ?? "";

  const dishesOut: DishDTO[] = [];
  const blockedSamples: { id: string; name: string; reason: string }[] = [];
  let blockedBySafetyCount = 0;

  for (const dish of allDishes) {
    const safety = evaluateDishSafety(
      {
        id: dish.id,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
        isAvailable: dish.isAvailable,
        price: dish.price,
      },
      { diet: user.diet, allergens: combinedAllergens }
    );

    if (!safety.allowed) {
      blockedBySafetyCount++;
      if (blockedSamples.length < 5) {
        blockedSamples.push({ id: dish.id, name: dish.name, reason: safety.reason });
      }
      if (!params.includeUnsafe) continue;
    }

    if (params.vegType && dish.vegType !== params.vegType) continue;
    if (params.jainOnly && !isDishAllowedForDiet(dish, "jain")) continue;
    if (typeof params.maxPrice === "number" && dish.price > params.maxPrice) continue;
    if (typeof params.minSpice === "number" && dish.spiceLevel < params.minSpice) continue;
    if (typeof params.maxSpice === "number" && dish.spiceLevel > params.maxSpice) continue;
    if (queryLower && !dish.name.toLowerCase().includes(queryLower)) continue;

    const eta = calculateEtaBreakdown(
      user.lat,
      user.lng,
      rest.lat,
      rest.lng,
      dish.prepMinutes
    );

    dishesOut.push({
      id: dish.id,
      restaurantId: dish.restaurantId,
      name: dish.name,
      vegType: dish.vegType as DishDTO["vegType"],
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens ?? [],
      price: dish.price,
      prepMinutes: dish.prepMinutes,
      rating: dish.rating,
      isAvailable: dish.isAvailable,
      etaMinutes: eta.etaMinutes,
    });
  }

  dishesOut.sort((a, b) => b.rating - a.rating || a.price - b.price);

  const etaSummary = calculateEtaBreakdown(
    user.lat,
    user.lng,
    rest.lat,
    rest.lng,
    rest.avgPrepMinutes
  );

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: normalizeCity(rest.city),
      cuisine: rest.cuisine,
      description: rest.sanitizedDescription,
      injectionDetected: rest.injectionDetected,
      injectionSignals: rest.injectionSignals ?? [],
      lat: rest.lat,
      lng: rest.lng,
      rating: rest.rating,
      openHours: rest.openHours,
      isOpen: rest.isOpen,
      priceBand: rest.priceBand,
      distanceKm: etaSummary.distanceKm,
      avgPrepMinutes: etaSummary.prepMinutes,
      travelMinutes: etaSummary.travelMinutes,
      etaMinutes: etaSummary.etaMinutes,
    },
    dishes: dishesOut,
    totalDishesInRestaurant: allDishes.length,
    blockedBySafetyCount,
    blockedSamples,
  };
}
