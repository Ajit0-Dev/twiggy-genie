import { and, desc, eq, gt, isNull } from "drizzle-orm";
import {
  CONFIRMATION_TTL_MINUTES,
  HIGH_VALUE_THRESHOLD_INR,
  type OrderStatus,
  type VegType,
} from "@/lib/constants";
import type { OrderDTO, OrderPreviewDTO, PublicUser } from "@/lib/types";
import { schema, type AppDb } from "@/server/db";
import { recordGuardrailEvent } from "./audit";
import { getCart, invalidateActiveConfirmations } from "./cart";
import { computeCartHash } from "./confirmation";
import { DomainError } from "./errors";
import { calculateEtaBreakdown } from "./eta";
import {
  calculateBillBreakdown,
  evaluateDishSafety,
  requiresHighValueConfirmation,
} from "./guardrails";
import {
  buildOrderTimeline,
  canCancelStatus,
  computeRemainingMinutes,
  computeSimulatedOrderStatus,
} from "./order-simulator";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function previewOrder(
  db: AppDb,
  user: PublicUser
): Promise<OrderPreviewDTO> {
  const cart = await getCart(db, user);

  if (cart.items.length === 0 || !cart.restaurantId || !cart.restaurantName) {
    throw new DomainError(
      "CART_EMPTY",
      "Your cart is empty. Add at least one dish before previewing an order.",
      400
    );
  }

  const [restaurant] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, cart.restaurantId))
    .limit(1);

  if (!restaurant || !restaurant.isOpen) {
    await recordGuardrailEvent(db, {
      userId: user.id,
      eventType: "CLOSED_BLOCK",
      severity: "blocked",
      toolName: "preview_order",
      targetId: cart.restaurantId,
      reason: `Cannot preview order: "${cart.restaurantName}" is currently closed.`,
    });
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `Sorry, "${cart.restaurantName}" (${cart.restaurantId}) is currently closed and cannot take orders.`,
      409
    );
  }

  // Re-verify all items against user's current diet & allergen profile
  for (const item of cart.items) {
    const safety = evaluateDishSafety(
      {
        id: item.dishId,
        name: item.dishName,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
        isAvailable: true,
        price: item.unitPrice,
      },
      { diet: user.diet, allergens: user.allergens }
    );
    if (!safety.allowed) {
      throw new DomainError(safety.code, safety.reason, 422, { dishId: item.dishId });
    }
  }

  const maxPrep = Math.max(...cart.items.map((item) => item.prepMinutes));
  const etaMinutes = calculateEtaBreakdown(
    user.lat,
    user.lng,
    restaurant.lat,
    restaurant.lng,
    maxPrep
  ).etaMinutes;

  const cartHash = computeCartHash({
    userId: user.id,
    restaurantId: restaurant.id,
    deliveryAddress: user.addressText,
    totalAmount: cart.bill.total,
    items: cart.items.map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
  });

  // Invalidate any older pending confirmation tokens for cleanliness
  await invalidateActiveConfirmations(db, user.id, "SUPERSEDED_BY_NEW_PREVIEW");

  const ttlSeconds = CONFIRMATION_TTL_MINUTES * 60;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  const highValue = requiresHighValueConfirmation(cart.bill.total);

  const [tokenRow] = await db
    .insert(schema.confirmationTokens)
    .values({
      userId: user.id,
      restaurantId: restaurant.id,
      cartHash,
      totalAmount: cart.bill.total,
      requiresHighValueAck: highValue,
      expiresAt,
    })
    .returning();

  await recordGuardrailEvent(db, {
    userId: user.id,
    eventType: highValue ? "HIGH_VALUE_GATE" : "CONFIRMATION_ISSUED",
    severity: highValue ? "warning" : "info",
    toolName: "preview_order",
    targetId: tokenRow.id,
    reason: highValue
      ? `Issued confirmation token for high-value order ₹${cart.bill.total} (> ₹${HIGH_VALUE_THRESHOLD_INR}). Second confirmation required.`
      : `Issued cart-hash-locked confirmation token for ₹${cart.bill.total} (TTL ${CONFIRMATION_TTL_MINUTES} min).`,
    metadata: {
      restaurantId: restaurant.id,
      total: cart.bill.total,
      cartHashPrefix: cartHash.slice(0, 12),
      requiresHighValueAck: highValue,
    },
  });

  const message = highValue
    ? `This order totals ₹${cart.bill.total}, which is above ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user for explicit second confirmation before calling place_order with confirm_high_value=true.`
    : `Preview ready (₹${cart.bill.total}, ETA ~${etaMinutes} mins). Ask the user to say "yes" to confirm, then call place_order with confirmation_id="${tokenRow.id}".`;

  return {
    confirmationId: tokenRow.id,
    cartHash,
    expiresAt: expiresAt.toISOString(),
    ttlSeconds,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    deliveryAddress: user.addressText,
    items: cart.items,
    bill: cart.bill,
    etaMinutes,
    requiresHighValueAck: highValue,
    highValueThreshold: HIGH_VALUE_THRESHOLD_INR,
    warnings: cart.warnings,
    message,
  };
}

export async function placeOrder(
  db: AppDb,
  user: PublicUser,
  input: {
    confirmationId?: string;
    confirmHighValue?: boolean;
  }
): Promise<OrderDTO> {
  const confirmationId = input.confirmationId?.trim() ?? "";

  if (!confirmationId || !UUID_REGEX.test(confirmationId)) {
    await recordGuardrailEvent(db, {
      userId: user.id,
      eventType: "CONFIRMATION_REJECTED",
      severity: "blocked",
      toolName: "place_order",
      targetId: confirmationId || null,
      reason: "Rejected place_order without a valid confirmation_id from preview_order.",
    });
    throw new DomainError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id returned by preview_order.",
      400
    );
  }

  const createdOrderId = await db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;

    const [token] = await tdb
      .select()
      .from(schema.confirmationTokens)
      .where(
        and(
          eq(schema.confirmationTokens.id, confirmationId),
          eq(schema.confirmationTokens.userId, user.id)
        )
      )
      .limit(1);

    if (!token) {
      await recordGuardrailEvent(tdb, {
        userId: user.id,
        eventType: "CONFIRMATION_REJECTED",
        severity: "blocked",
        toolName: "place_order",
        targetId: confirmationId,
        reason: "Confirmation ID not found or belongs to another user.",
      });
      throw new DomainError(
        "INVALID_CONFIRMATION_ID",
        "Confirmation ID is invalid or does not belong to your account.",
        403
      );
    }

    if (token.usedAt) {
      throw new DomainError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation ID has already been used to place an order.",
        409
      );
    }

    if (token.invalidatedReason) {
      throw new DomainError(
        "CONFIRMATION_INVALIDATED",
        `This confirmation ID was invalidated (${token.invalidatedReason}). Please call preview_order again.`,
        409
      );
    }

    const now = new Date();
    if (token.expiresAt.getTime() <= now.getTime()) {
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        "This confirmation ID has expired. Please call preview_order again to get a fresh one.",
        409
      );
    }

    // Re-read authoritative user profile (delivery address can NEVER be overridden by tool text)
    const [freshUser] = await tdb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .limit(1);

    if (!freshUser) {
      throw new DomainError("USER_NOT_FOUND", "User account not found.", 404);
    }

    const [cart] = await tdb
      .select()
      .from(schema.carts)
      .where(eq(schema.carts.userId, user.id))
      .limit(1);

    if (!cart || !cart.restaurantId) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.", 400);
    }

    const [restaurant] = await tdb
      .select()
      .from(schema.restaurants)
      .where(eq(schema.restaurants.id, cart.restaurantId))
      .limit(1);

    if (!restaurant || !restaurant.isOpen) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `Sorry, "${restaurant?.name ?? cart.restaurantId}" is currently closed.`,
        409
      );
    }

    const rows = await tdb
      .select({
        quantity: schema.cartItems.quantity,
        dish: schema.dishes,
      })
      .from(schema.cartItems)
      .innerJoin(schema.dishes, eq(schema.cartItems.dishId, schema.dishes.id))
      .where(eq(schema.cartItems.cartId, cart.id));

    if (rows.length === 0) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.", 400);
    }

    // Re-enforce diet & allergens at order commit time (defense against race/profile change)
    for (const { dish } of rows) {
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
        { diet: freshUser.diet as PublicUser["diet"], allergens: freshUser.allergens ?? [] }
      );
      if (!safety.allowed) {
        throw new DomainError(safety.code, safety.reason, 422, { dishId: dish.id });
      }
    }

    const bill = calculateBillBreakdown(
      rows.map(({ dish, quantity }) => ({ unitPrice: dish.price, quantity }))
    );

    const currentCartHash = computeCartHash({
      userId: user.id,
      restaurantId: restaurant.id,
      deliveryAddress: freshUser.addressText,
      totalAmount: bill.total,
      items: rows.map(({ dish, quantity }) => ({
        dishId: dish.id,
        quantity,
        unitPrice: dish.price,
      })),
    });

    if (currentCartHash !== token.cartHash) {
      await tdb
        .update(schema.confirmationTokens)
        .set({ invalidatedReason: "CART_HASH_MISMATCH" })
        .where(eq(schema.confirmationTokens.id, token.id));
      throw new DomainError(
        "CART_MODIFIED_REPREVIEW_REQUIRED",
        "Your cart or delivery address changed after preview_order. Call preview_order again to confirm the updated total.",
        409
      );
    }

    // Hard guardrail: Orders above ₹2,000 require explicit second confirmation
    if (requiresHighValueConfirmation(bill.total) && input.confirmHighValue !== true) {
      await recordGuardrailEvent(tdb, {
        userId: user.id,
        eventType: "HIGH_VALUE_GATE",
        severity: "blocked",
        toolName: "place_order",
        targetId: token.id,
        reason: `Blocked high-value order ₹${bill.total} (> ₹${HIGH_VALUE_THRESHOLD_INR}) because confirm_high_value was not explicitly set to true.`,
        metadata: { total: bill.total, threshold: HIGH_VALUE_THRESHOLD_INR },
      });
      throw new DomainError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total ₹${bill.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit second confirmation is required (pass confirm_high_value=true after confirming with the user).`,
        409,
        {
          total: bill.total,
          threshold: HIGH_VALUE_THRESHOLD_INR,
          confirmationId: token.id,
        }
      );
    }

    // Atomic single-use consume (prevents concurrent double-order race conditions)
    const [consumed] = await tdb
      .update(schema.confirmationTokens)
      .set({
        usedAt: now,
        highValueAckAt: requiresHighValueConfirmation(bill.total) ? now : null,
      })
      .where(
        and(
          eq(schema.confirmationTokens.id, token.id),
          eq(schema.confirmationTokens.userId, user.id),
          isNull(schema.confirmationTokens.usedAt),
          isNull(schema.confirmationTokens.invalidatedReason),
          gt(schema.confirmationTokens.expiresAt, now)
        )
      )
      .returning();

    if (!consumed) {
      throw new DomainError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation ID has already been consumed or expired.",
        409
      );
    }

    const maxPrep = Math.max(...rows.map(({ dish }) => dish.prepMinutes));
    const etaMinutes = calculateEtaBreakdown(
      freshUser.lat,
      freshUser.lng,
      restaurant.lat,
      restaurant.lng,
      maxPrep
    ).etaMinutes;

    const [order] = await tdb
      .insert(schema.orders)
      .values({
        userId: user.id,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        confirmationTokenId: consumed.id,
        status: "PLACED",
        deliveryAddress: freshUser.addressText,
        subtotal: bill.subtotal,
        deliveryFee: bill.deliveryFee,
        taxes: bill.taxes,
        totalAmount: bill.total,
        etaMinutes,
        createdAt: now,
        statusUpdatedAt: now,
      })
      .returning();

    await tdb.insert(schema.orderItems).values(
      rows.map(({ dish, quantity }) => ({
        orderId: order.id,
        dishId: dish.id,
        dishName: dish.name,
        vegType: dish.vegType,
        quantity,
        unitPrice: dish.price,
        lineTotal: dish.price * quantity,
      }))
    );

    // Clear cart
    await tdb.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
    await tdb
      .update(schema.carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(schema.carts.id, cart.id));

    await recordGuardrailEvent(tdb, {
      userId: user.id,
      eventType: "ORDER_PLACED",
      severity: "info",
      toolName: "place_order",
      targetId: order.id,
      reason: `Order placed at ${restaurant.name} for ₹${bill.total} using single-use confirmation token.`,
      metadata: {
        restaurantId: restaurant.id,
        total: bill.total,
        confirmationId: consumed.id,
      },
    });

    return order.id;
  });

  return getOrderById(db, user, createdOrderId);
}

async function hydrateOrder(
  db: AppDb,
  orderRow: typeof schema.orders.$inferSelect
): Promise<OrderDTO> {
  const sim = computeSimulatedOrderStatus(
    orderRow.createdAt,
    orderRow.status as OrderStatus
  );

  let currentStatus = orderRow.status as OrderStatus;
  let statusUpdatedAt = orderRow.statusUpdatedAt;

  if (sim.changed) {
    currentStatus = sim.status;
    statusUpdatedAt = new Date();
    await db
      .update(schema.orders)
      .set({ status: currentStatus, statusUpdatedAt })
      .where(eq(schema.orders.id, orderRow.id));
  }

  const items = await db
    .select()
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, orderRow.id));

  return {
    id: orderRow.id,
    userId: orderRow.userId,
    restaurantId: orderRow.restaurantId,
    restaurantName: orderRow.restaurantName,
    status: currentStatus,
    deliveryAddress: orderRow.deliveryAddress,
    items: items.map((item) => ({
      dishId: item.dishId,
      dishName: item.dishName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      vegType: item.vegType as VegType,
    })),
    subtotal: orderRow.subtotal,
    deliveryFee: orderRow.deliveryFee,
    taxes: orderRow.taxes,
    totalAmount: orderRow.totalAmount,
    etaMinutes: orderRow.etaMinutes,
    remainingMinutes: computeRemainingMinutes(
      orderRow.createdAt,
      orderRow.etaMinutes,
      currentStatus
    ),
    createdAt: orderRow.createdAt.toISOString(),
    statusUpdatedAt: statusUpdatedAt.toISOString(),
    cancelledAt: orderRow.cancelledAt ? orderRow.cancelledAt.toISOString() : null,
    cancelReason: orderRow.cancelReason,
    timeline: buildOrderTimeline(orderRow.createdAt, currentStatus, orderRow.cancelledAt),
    canCancel: canCancelStatus(currentStatus),
  };
}

export async function getOrderById(
  db: AppDb,
  user: PublicUser,
  orderIdRaw: string
): Promise<OrderDTO> {
  const orderId = orderIdRaw.trim();
  if (!UUID_REGEX.test(orderId)) {
    throw new DomainError("ORDER_NOT_FOUND", `Order "${orderId}" was not found.`, 404);
  }

  const [orderRow] = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, user.id)))
    .limit(1);

  if (!orderRow) {
    throw new DomainError("ORDER_NOT_FOUND", `Order "${orderId}" was not found.`, 404);
  }

  return hydrateOrder(db, orderRow);
}

export async function listOrders(
  db: AppDb,
  user: PublicUser,
  limit = 20
): Promise<OrderDTO[]> {
  const rows = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.userId, user.id))
    .orderBy(desc(schema.orders.createdAt))
    .limit(limit);

  const hydrated: OrderDTO[] = [];
  for (const row of rows) {
    hydrated.push(await hydrateOrder(db, row));
  }
  return hydrated;
}

export async function cancelOrder(
  db: AppDb,
  user: PublicUser,
  orderIdRaw: string,
  reason = "Cancelled by user"
): Promise<OrderDTO> {
  const current = await getOrderById(db, user, orderIdRaw);

  if (current.status === "CANCELLED") {
    return current;
  }

  if (!canCancelStatus(current.status)) {
    throw new DomainError(
      "CANNOT_CANCEL_IN_STATE",
      `Order cannot be cancelled once it is "${current.status}". Orders can only be cancelled during PLACED or ACCEPTED stages.`,
      409,
      { orderId: current.id, status: current.status }
    );
  }

  const now = new Date();
  await db
    .update(schema.orders)
    .set({
      status: "CANCELLED",
      cancelReason: reason,
      cancelledAt: now,
      statusUpdatedAt: now,
    })
    .where(and(eq(schema.orders.id, current.id), eq(schema.orders.userId, user.id)));

  await recordGuardrailEvent(db, {
    userId: user.id,
    eventType: "ORDER_CANCELLED",
    severity: "info",
    toolName: "cancel_order",
    targetId: current.id,
    reason: `Order cancelled during ${current.status}: ${reason}`,
  });

  return getOrderById(db, user, current.id);
}

/**
 * G2: Builds a lightweight preference memory summary from the user's past orders
 * so Genie can suggest "your usual from Chaat Hub 1?".
 */
export async function getUserPreferenceSummary(
  db: AppDb,
  userId: string
): Promise<{
  totalOrders: number;
  favoriteRestaurant: { id: string; name: string; count: number } | null;
  topDishes: { dishId: string; dishName: string; restaurantName: string; count: number }[];
}> {
  const pastOrders = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.userId, userId))
    .orderBy(desc(schema.orders.createdAt))
    .limit(20);

  const nonCancelled = pastOrders.filter((o) => o.status !== "CANCELLED");
  if (nonCancelled.length === 0) {
    return { totalOrders: 0, favoriteRestaurant: null, topDishes: [] };
  }

  const restCounts = new Map<string, { id: string; name: string; count: number }>();
  const dishCounts = new Map<
    string,
    { dishId: string; dishName: string; restaurantName: string; count: number }
  >();

  for (const order of nonCancelled) {
    const r = restCounts.get(order.restaurantId) ?? {
      id: order.restaurantId,
      name: order.restaurantName,
      count: 0,
    };
    r.count++;
    restCounts.set(order.restaurantId, r);

    const items = await db
      .select()
      .from(schema.orderItems)
      .where(eq(schema.orderItems.orderId, order.id));

    for (const item of items) {
      const d = dishCounts.get(item.dishId) ?? {
        dishId: item.dishId,
        dishName: item.dishName,
        restaurantName: order.restaurantName,
        count: 0,
      };
      d.count += item.quantity;
      dishCounts.set(item.dishId, d);
    }
  }

  const favoriteRestaurant =
    Array.from(restCounts.values()).sort((a, b) => b.count - a.count)[0] ?? null;
  const topDishes = Array.from(dishCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  return {
    totalOrders: nonCancelled.length,
    favoriteRestaurant,
    topDishes,
  };
}
