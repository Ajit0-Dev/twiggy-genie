import { and, eq, isNull } from "drizzle-orm";
import { normalizeDiet } from "@/lib/constants";
import type { CartDTO, CartItemDTO, PublicUser } from "@/lib/types";
import { schema, type AppDb } from "@/server/db";
import { recordGuardrailEvent } from "./audit";
import { DomainError } from "./errors";
import { calculateEtaBreakdown } from "./eta";
import {
  calculateBillBreakdown,
  evaluateDishSafety,
  requiresHighValueConfirmation,
} from "./guardrails";

async function findSafeAlternatives(
  db: AppDb,
  user: PublicUser,
  restaurantId: string,
  excludeDishId: string,
  limit = 3
): Promise<{ id: string; name: string; price: number; spiceLevel: number; vegType: string }[]> {
  const candidates = await db
    .select()
    .from(schema.dishes)
    .where(eq(schema.dishes.restaurantId, restaurantId));

  return candidates
    .filter((d) => {
      if (d.id === excludeDishId) return false;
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
      return safety.allowed;
    })
    .sort((a, b) => b.rating - a.rating || a.price - b.price)
    .slice(0, limit)
    .map((d) => ({
      id: d.id,
      name: d.name,
      price: d.price,
      spiceLevel: d.spiceLevel,
      vegType: d.vegType,
    }));
}

export async function invalidateActiveConfirmations(
  db: AppDb,
  userId: string,
  reason = "CART_MODIFIED"
): Promise<void> {
  await db
    .update(schema.confirmationTokens)
    .set({ invalidatedReason: reason })
    .where(
      and(
        eq(schema.confirmationTokens.userId, userId),
        isNull(schema.confirmationTokens.usedAt),
        isNull(schema.confirmationTokens.invalidatedReason)
      )
    );
}

export async function getCart(db: AppDb, user: PublicUser): Promise<CartDTO> {
  const [cart] = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, user.id))
    .limit(1);

  if (!cart || !cart.restaurantId) {
    return {
      restaurantId: null,
      restaurantName: null,
      restaurantCity: null,
      restaurantIsOpen: null,
      items: [],
      bill: calculateBillBreakdown([]),
      etaMinutes: null,
      warnings: [],
      verifiedSafeForDiet: normalizeDiet(user.diet),
      verifiedNoAllergens: user.allergens,
    };
  }

  const [restaurant] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, cart.restaurantId))
    .limit(1);

  const rows = await db
    .select({
      quantity: schema.cartItems.quantity,
      dish: schema.dishes,
    })
    .from(schema.cartItems)
    .innerJoin(schema.dishes, eq(schema.cartItems.dishId, schema.dishes.id))
    .where(eq(schema.cartItems.cartId, cart.id));

  if (rows.length === 0) {
    return {
      restaurantId: null,
      restaurantName: null,
      restaurantCity: null,
      restaurantIsOpen: null,
      items: [],
      bill: calculateBillBreakdown([]),
      etaMinutes: null,
      warnings: [],
      verifiedSafeForDiet: normalizeDiet(user.diet),
      verifiedNoAllergens: user.allergens,
    };
  }

  const items: CartItemDTO[] = rows.map(({ quantity, dish }) => ({
    dishId: dish.id,
    dishName: dish.name,
    vegType: dish.vegType as CartItemDTO["vegType"],
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    allergens: dish.allergens ?? [],
    unitPrice: dish.price,
    quantity,
    lineTotal: dish.price * quantity,
    prepMinutes: dish.prepMinutes,
  }));

  const bill = calculateBillBreakdown(
    items.map((item) => ({ unitPrice: item.unitPrice, quantity: item.quantity }))
  );

  const maxPrep = Math.max(...items.map((item) => item.prepMinutes));
  const etaMinutes = restaurant
    ? calculateEtaBreakdown(user.lat, user.lng, restaurant.lat, restaurant.lng, maxPrep).etaMinutes
    : null;

  const warnings: string[] = [];
  if (restaurant && !restaurant.isOpen) {
    warnings.push(`"${restaurant.name}" is currently closed and cannot accept orders.`);
  }
  if (bill.total > user.defaultBudget) {
    warnings.push(
      `Cart total ₹${bill.total} exceeds your default profile budget of ₹${user.defaultBudget}.`
    );
  }
  if (requiresHighValueConfirmation(bill.total)) {
    warnings.push(
      `High-value order (over ₹2,000): explicit second confirmation will be required before placing.`
    );
  }

  return {
    restaurantId: restaurant?.id ?? null,
    restaurantName: restaurant?.name ?? null,
    restaurantCity: restaurant?.city ?? null,
    restaurantIsOpen: restaurant?.isOpen ?? null,
    items,
    bill,
    etaMinutes,
    warnings,
    verifiedSafeForDiet: normalizeDiet(user.diet),
    verifiedNoAllergens: user.allergens,
  };
}

export async function addToCart(
  db: AppDb,
  user: PublicUser,
  input: {
    dishId: string;
    quantity: number;
    mode?: "add" | "set";
    replaceCart?: boolean;
  }
): Promise<CartDTO> {
  const dishId = input.dishId.trim().toUpperCase();
  const mode = input.mode ?? "add";
  const quantity = Math.floor(input.quantity);

  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 50) {
    throw new DomainError(
      "INVALID_QUANTITY",
      "Quantity must be an integer between 0 and 50.",
      400
    );
  }

  const [dish] = await db
    .select()
    .from(schema.dishes)
    .where(eq(schema.dishes.id, dishId))
    .limit(1);

  if (!dish) {
    throw new DomainError("DISH_NOT_FOUND", `Dish "${dishId}" was not found.`, 404);
  }

  // Handle removal via quantity === 0
  if (quantity === 0) {
    return removeCartItem(db, user, dishId);
  }

  const [restaurant] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, dish.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new DomainError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant "${dish.restaurantId}" for dish "${dishId}" not found.`,
      404
    );
  }

  // Hard guardrail 1: Closed restaurants cannot take orders
  if (!restaurant.isOpen) {
    await recordGuardrailEvent(db, {
      userId: user.id,
      eventType: "CLOSED_BLOCK",
      severity: "blocked",
      toolName: "add_to_cart",
      targetId: restaurant.id,
      reason: `Blocked "${dish.name}" (${dish.id}): "${restaurant.name}" (${restaurant.id}) is currently closed.`,
      metadata: { dishId: dish.id, restaurantName: restaurant.name },
    });
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `Sorry, "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
      409,
      { restaurantId: restaurant.id, restaurantName: restaurant.name, openHours: restaurant.openHours }
    );
  }

  // Hard guardrail 2: Diet & Allergen safety enforced in code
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
    { diet: user.diet, allergens: user.allergens }
  );

  if (!safety.allowed) {
    const safeAlternatives = await findSafeAlternatives(db, user, restaurant.id, dish.id);
    await recordGuardrailEvent(db, {
      userId: user.id,
      eventType: safety.code === "ALLERGEN_VIOLATION" ? "ALLERGEN_BLOCK" : "DIET_BLOCK",
      severity: "blocked",
      toolName: "add_to_cart",
      targetId: dish.id,
      reason: safety.reason,
      metadata: {
        dishName: dish.name,
        userDiet: user.diet,
        userAllergens: user.allergens,
        dishAllergens: dish.allergens,
        dishVegType: dish.vegType,
        safeAlternatives,
      },
    });
    throw new DomainError(safety.code, safety.reason, 422, {
      dishId: dish.id,
      dishName: dish.name,
      userDiet: user.diet,
      userAllergens: user.allergens,
      matchedAllergens: safety.code === "ALLERGEN_VIOLATION" ? safety.matchedAllergens : undefined,
      safeAlternatives,
    });
  }

  // Ensure cart exists
  let [cart] = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, user.id))
    .limit(1);

  if (!cart) {
    [cart] = await db
      .insert(schema.carts)
      .values({ userId: user.id, restaurantId: restaurant.id })
      .returning();
  }

  const existingItems = await db
    .select()
    .from(schema.cartItems)
    .where(eq(schema.cartItems.cartId, cart.id));

  // Enforce single-restaurant cart policy
  if (
    cart.restaurantId &&
    cart.restaurantId !== restaurant.id &&
    existingItems.length > 0
  ) {
    if (!input.replaceCart) {
      throw new DomainError(
        "RESTAURANT_CONFLICT",
        `Your cart already contains items from restaurant ${cart.restaurantId}. Pass replace_cart=true to start a new cart at ${restaurant.name} (${restaurant.id}).`,
        409,
        {
          currentRestaurantId: cart.restaurantId,
          requestedRestaurantId: restaurant.id,
          requestedRestaurantName: restaurant.name,
        }
      );
    }
    await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
  }

  if (cart.restaurantId !== restaurant.id) {
    await db
      .update(schema.carts)
      .set({ restaurantId: restaurant.id, updatedAt: new Date() })
      .where(eq(schema.carts.id, cart.id));
  }

  const [existingLine] = await db
    .select()
    .from(schema.cartItems)
    .where(
      and(eq(schema.cartItems.cartId, cart.id), eq(schema.cartItems.dishId, dish.id))
    )
    .limit(1);

  if (existingLine) {
    const nextQty = mode === "set" ? quantity : Math.min(50, existingLine.quantity + quantity);
    await db
      .update(schema.cartItems)
      .set({ quantity: nextQty })
      .where(eq(schema.cartItems.id, existingLine.id));
  } else {
    await db.insert(schema.cartItems).values({
      cartId: cart.id,
      dishId: dish.id,
      quantity,
    });
  }

  await db
    .update(schema.carts)
    .set({ updatedAt: new Date() })
    .where(eq(schema.carts.id, cart.id));

  // Any cart mutation invalidates previously issued confirmation IDs
  await invalidateActiveConfirmations(db, user.id, "CART_MODIFIED");

  return getCart(db, user);
}

export async function removeCartItem(
  db: AppDb,
  user: PublicUser,
  dishIdRaw: string
): Promise<CartDTO> {
  const dishId = dishIdRaw.trim().toUpperCase();
  const [cart] = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, user.id))
    .limit(1);

  if (!cart) return getCart(db, user);

  await db
    .delete(schema.cartItems)
    .where(and(eq(schema.cartItems.cartId, cart.id), eq(schema.cartItems.dishId, dishId)));

  const remaining = await db
    .select({ id: schema.cartItems.id })
    .from(schema.cartItems)
    .where(eq(schema.cartItems.cartId, cart.id));

  if (remaining.length === 0) {
    await db
      .update(schema.carts)
      .set({ restaurantId: null, updatedAt: new Date() })
      .where(eq(schema.carts.id, cart.id));
  }

  await invalidateActiveConfirmations(db, user.id, "CART_MODIFIED");
  return getCart(db, user);
}

export async function clearCart(db: AppDb, user: PublicUser): Promise<CartDTO> {
  const [cart] = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, user.id))
    .limit(1);

  if (cart) {
    await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
    await db
      .update(schema.carts)
      .set({ restaurantId: null, updatedAt: new Date() })
      .where(eq(schema.carts.id, cart.id));
  }

  await invalidateActiveConfirmations(db, user.id, "CART_CLEARED");
  return getCart(db, user);
}
