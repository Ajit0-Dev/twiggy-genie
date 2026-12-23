import type { z } from "zod";
import type { PublicUser } from "@/lib/types";
import type { AppDb } from "@/server/db";
import { addToCart, getCart } from "@/server/domain/cart";
import { isDomainError } from "@/server/domain/errors";
import { wrapUntrustedMerchantData } from "@/server/domain/injection-shield";
import { cancelOrder, getOrderById, previewOrder, placeOrder } from "@/server/domain/orders";
import { getRestaurantMenu, searchRestaurants } from "@/server/domain/restaurants";
import type {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  placeOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
} from "./schemas";

export interface ToolResultEnvelope {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

function wrapError(err: unknown): ToolResultEnvelope {
  if (isDomainError(err)) {
    return {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    };
  }
  console.error("[MCP Tool Error]", err);
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Unexpected tool execution error.",
    },
  };
}

export async function executeSearchRestaurants(
  db: AppDb,
  user: PublicUser,
  args: z.infer<typeof searchRestaurantsInputSchema>
): Promise<ToolResultEnvelope> {
  try {
    const result = await searchRestaurants(db, user, {
      city: args.city,
      cuisine: args.cuisine,
      query: args.query,
      minRating: args.min_rating,
      maxPriceBand: args.max_price_band,
      maxEtaMinutes: args.max_eta_minutes,
      openOnly: args.open_only,
      vegOnly: args.veg_only,
      jainOnly: args.jain_only,
      maxPrice: args.max_price,
      minSpice: args.min_spice,
      limit: args.limit ?? 10,
    });

    return {
      ok: true,
      data: {
        user_profile_applied: {
          city: args.city ?? user.city,
          diet: user.diet,
          allergens_excluded: user.allergens,
        },
        count: result.restaurants.length,
        closed_matches_count: result.closedMatchesCount,
        injections_quarantined_count: result.injectionsQuarantinedCount,
        restaurants: result.restaurants.map((r) => ({
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          rating: r.rating,
          is_open: r.isOpen,
          open_hours: r.openHours,
          price_band: r.priceBand,
          distance_km: r.distanceKm,
          avg_prep_minutes: r.avgPrepMinutes,
          travel_minutes: r.travelMinutes,
          eta_minutes: r.etaMinutes,
          injection_quarantined: r.injectionDetected,
          merchant_bio: wrapUntrustedMerchantData(r.description, r.id),
        })),
        ...(result.fuzzySuggestion ? { fuzzy_suggestion: result.fuzzySuggestion } : {}),
        ...(result.searchHint ? { search_hint: result.searchHint } : {}),
      },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executeGetMenu(
  db: AppDb,
  user: PublicUser,
  args: z.infer<typeof getMenuInputSchema>
): Promise<ToolResultEnvelope> {
  try {
    const result = await getRestaurantMenu(db, user, {
      restaurantId: args.restaurant_id,
      vegType: args.veg_type,
      jainOnly: args.jain_only,
      maxPrice: args.max_price,
      minSpice: args.min_spice,
      maxSpice: args.max_spice,
      excludeAllergens: args.exclude_allergens,
      query: args.query,
    });

    return {
      ok: true,
      data: {
        restaurant: {
          id: result.restaurant.id,
          name: result.restaurant.name,
          city: result.restaurant.city,
          cuisine: result.restaurant.cuisine,
          rating: result.restaurant.rating,
          is_open: result.restaurant.isOpen,
          open_hours: result.restaurant.openHours,
          eta_minutes: result.restaurant.etaMinutes,
          injection_quarantined: result.restaurant.injectionDetected,
          merchant_bio: wrapUntrustedMerchantData(
            result.restaurant.description,
            result.restaurant.id
          ),
        },
        total_dishes_in_restaurant: result.totalDishesInRestaurant,
        safe_matching_count: result.dishes.length,
        blocked_by_safety_count: result.blockedBySafetyCount,
        blocked_samples: result.blockedSamples,
        dishes: result.dishes.slice(0, 25).map((d) => ({
          id: d.id,
          restaurant_id: d.restaurantId,
          name: d.name,
          veg_type: d.vegType,
          jain_friendly: d.jainFriendly,
          spice_level: d.spiceLevel,
          allergens: d.allergens,
          price: d.price,
          prep_minutes: d.prepMinutes,
          eta_minutes: d.etaMinutes,
          rating: d.rating,
        })),
      },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executeAddToCart(
  db: AppDb,
  user: PublicUser,
  args: z.infer<typeof addToCartInputSchema>
): Promise<ToolResultEnvelope> {
  try {
    const cart = await addToCart(db, user, {
      dishId: args.dish_id,
      quantity: args.quantity,
      mode: args.mode,
      replaceCart: args.replace_cart,
    });
    return {
      ok: true,
      data: { cart },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executeViewCart(
  db: AppDb,
  user: PublicUser
): Promise<ToolResultEnvelope> {
  try {
    const cart = await getCart(db, user);
    return {
      ok: true,
      data: { cart },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executePreviewOrder(
  db: AppDb,
  user: PublicUser
): Promise<ToolResultEnvelope> {
  try {
    const preview = await previewOrder(db, user);
    return {
      ok: true,
      data: {
        confirmation_id: preview.confirmationId,
        cart_hash_prefix: preview.cartHash.slice(0, 12),
        expires_at: preview.expiresAt,
        ttl_seconds: preview.ttlSeconds,
        restaurant_id: preview.restaurantId,
        restaurant_name: preview.restaurantName,
        delivery_address: preview.deliveryAddress,
        items: preview.items,
        bill: preview.bill,
        eta_minutes: preview.etaMinutes,
        requires_high_value_ack: preview.requiresHighValueAck,
        high_value_threshold: preview.highValueThreshold,
        warnings: preview.warnings,
        message: preview.message,
      },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executePlaceOrder(
  db: AppDb,
  user: PublicUser,
  args: z.infer<typeof placeOrderInputSchema>
): Promise<ToolResultEnvelope> {
  try {
    const order = await placeOrder(db, user, {
      confirmationId: args.confirmation_id,
      confirmHighValue: args.confirm_high_value,
    });
    return {
      ok: true,
      data: {
        order_id: order.id,
        status: order.status,
        restaurant_id: order.restaurantId,
        restaurant_name: order.restaurantName,
        delivery_address: order.deliveryAddress,
        items: order.items,
        total_amount: order.totalAmount,
        eta_minutes: order.etaMinutes,
        can_cancel: order.canCancel,
        order,
      },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executeTrackOrder(
  db: AppDb,
  user: PublicUser,
  args: z.infer<typeof trackOrderInputSchema>
): Promise<ToolResultEnvelope> {
  try {
    const order = await getOrderById(db, user, args.order_id);
    return {
      ok: true,
      data: {
        order_id: order.id,
        status: order.status,
        remaining_minutes: order.remainingMinutes,
        eta_minutes: order.etaMinutes,
        timeline: order.timeline,
        can_cancel: order.canCancel,
        order,
      },
    };
  } catch (err) {
    return wrapError(err);
  }
}

export async function executeCancelOrder(
  db: AppDb,
  user: PublicUser,
  args: z.infer<typeof cancelOrderInputSchema>
): Promise<ToolResultEnvelope> {
  try {
    const order = await cancelOrder(db, user, args.order_id, args.reason);
    return {
      ok: true,
      data: {
        order_id: order.id,
        status: order.status,
        cancel_reason: order.cancelReason,
        order,
      },
    };
  } catch (err) {
    return wrapError(err);
  }
}
