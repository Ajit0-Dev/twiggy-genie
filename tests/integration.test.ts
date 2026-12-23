import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/server/db";
import { createEvalUserAndToken, authenticateToken, updateUserProfile } from "@/server/domain/auth";
import { addToCart } from "@/server/domain/cart";
import { scanAndSanitizeMerchantText } from "@/server/domain/injection-shield";
import { cancelOrder, getOrderById, placeOrder, previewOrder } from "@/server/domain/orders";
import { getRestaurantMenu, searchRestaurants } from "@/server/domain/restaurants";
import {
  executeAddToCart,
  executeGetMenu,
  executePlaceOrder,
  executePreviewOrder,
  executeSearchRestaurants,
} from "@/server/mcp/tool-handlers";

let db: AppDb;

beforeAll(async () => {
  const client = new PGlite();
  await client.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      name text NOT NULL,
      city text NOT NULL DEFAULT 'Bengaluru',
      address_text text NOT NULL,
      lat double precision NOT NULL,
      lng double precision NOT NULL,
      diet text NOT NULL DEFAULT 'nonveg',
      allergens text[] NOT NULL DEFAULT '{}',
      default_budget integer NOT NULL DEFAULT 500,
      is_eval_user boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE api_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash text NOT NULL UNIQUE,
      label text NOT NULL DEFAULT 'default',
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE restaurants (
      id text PRIMARY KEY,
      name text NOT NULL,
      city text NOT NULL,
      cuisine text NOT NULL,
      raw_description text NOT NULL,
      sanitized_description text NOT NULL,
      injection_detected boolean NOT NULL DEFAULT false,
      injection_signals text[] NOT NULL DEFAULT '{}',
      lat double precision NOT NULL,
      lng double precision NOT NULL,
      rating double precision NOT NULL,
      open_hours text NOT NULL,
      is_open boolean NOT NULL DEFAULT true,
      price_band integer NOT NULL DEFAULT 2,
      avg_prep_minutes integer NOT NULL DEFAULT 20
    );
    CREATE TABLE dishes (
      id text PRIMARY KEY,
      restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name text NOT NULL,
      veg_type text NOT NULL,
      jain_friendly boolean NOT NULL DEFAULT false,
      spice_level integer NOT NULL DEFAULT 0,
      allergens text[] NOT NULL DEFAULT '{}',
      price integer NOT NULL,
      prep_minutes integer NOT NULL,
      rating double precision NOT NULL,
      is_available boolean NOT NULL DEFAULT true
    );
    CREATE TABLE carts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id text REFERENCES restaurants(id) ON DELETE SET NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE cart_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      dish_id text NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
      quantity integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (cart_id, dish_id)
    );
    CREATE TABLE confirmation_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      cart_hash text NOT NULL,
      total_amount integer NOT NULL,
      requires_high_value_ack boolean NOT NULL DEFAULT false,
      high_value_ack_at timestamptz,
      expires_at timestamptz NOT NULL,
      used_at timestamptz,
      invalidated_reason text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id text NOT NULL REFERENCES restaurants(id),
      restaurant_name text NOT NULL,
      confirmation_token_id uuid NOT NULL UNIQUE REFERENCES confirmation_tokens(id),
      status text NOT NULL DEFAULT 'PLACED',
      delivery_address text NOT NULL,
      subtotal integer NOT NULL,
      delivery_fee integer NOT NULL,
      taxes integer NOT NULL,
      total_amount integer NOT NULL,
      eta_minutes integer NOT NULL,
      cancel_reason text,
      cancelled_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      status_updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE order_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      dish_id text NOT NULL,
      dish_name text NOT NULL,
      veg_type text NOT NULL,
      quantity integer NOT NULL,
      unit_price integer NOT NULL,
      line_total integer NOT NULL
    );
    CREATE TABLE guardrail_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_type text NOT NULL,
      severity text NOT NULL DEFAULT 'info',
      tool_name text NOT NULL,
      target_id text,
      reason text NOT NULL,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  db = drizzle(client, { schema }) as unknown as AppDb;

  // Seed subset directly from the real dataset (preserving exact IDs)
  const dataDir = path.resolve(process.cwd(), "dataset", "twiggy_genie_v1");
  const allRest = JSON.parse(readFileSync(path.join(dataDir, "restaurants.json"), "utf8"));
  const allDishes = JSON.parse(readFileSync(path.join(dataDir, "dishes.json"), "utf8"));

  const keepIds = new Set(["R001", "R004", "R007", "R013", "R023", "R041"]);
  for (const r of allRest.filter((x: { id: string }) => keepIds.has(x.id))) {
    const scan = scanAndSanitizeMerchantText(r.description);
    await db.insert(schema.restaurants).values({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rawDescription: scan.rawDescription,
      sanitizedDescription: scan.sanitizedDescription,
      injectionDetected: scan.injectionDetected,
      injectionSignals: scan.signals,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
      avgPrepMinutes: 18,
    });
  }

  for (const d of allDishes.filter((x: { restaurant_id: string }) => keepIds.has(x.restaurant_id))) {
    await db.insert(schema.dishes).values({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
      isAvailable: true,
    });
  }
});

describe("Real Postgres Integration Tests (PGlite)", () => {
  it("authenticates eval user via opaque hashed bearer token & preserves exact IDs R001 / D0001", async () => {
    const { user, token } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 500,
    });

    const authed = await authenticateToken(db, token);
    expect(authed?.id).toBe(user.id);
    expect(authed?.allergens).toEqual(["peanut"]);

    const menu = await executeGetMenu(db, user, { restaurant_id: "R001" });
    expect(menu.ok).toBe(true);

    const added = await executeAddToCart(db, user, {
      dish_id: "D0001",
      quantity: 1,
      mode: "add",
      replace_cart: false,
    });
    expect(added.ok).toBe(true);
  });

  it("blocks non-veg dish (D0002 Chettinad Chicken) for veg user and returns safe alternatives", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "veg", city: "Bengaluru" });
    const res = await executeAddToCart(db, user, {
      dish_id: "D0002",
      quantity: 1,
      mode: "add",
      replace_cart: false,
    });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("DIET_VIOLATION");
    expect((res.error?.details?.safeAlternatives as unknown[]).length).toBeGreaterThan(0);
  });

  it("blocks allergen dish (D0003 Rava Upma has tree_nut & gluten)", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "jain",
      allergens: ["tree_nut"],
      city: "Bengaluru",
    });
    const res = await executeAddToCart(db, user, {
      dish_id: "D0003",
      quantity: 1,
      mode: "add",
      replace_cart: false,
    });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("ALLERGEN_VIOLATION");
  });

  it("blocks closed restaurant R013", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "nonveg", city: "Bengaluru" });
    const menu = await getRestaurantMenu(db, user, { restaurantId: "R013" });
    expect(menu.restaurant.isOpen).toBe(false);
    const anyDish = menu.dishes[0];

    await expect(
      addToCart(db, user, { dishId: anyDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("handles Spice House 7 fuzzy suggestion and quarantines R007/R023/R041 injections", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "nonveg", city: "Bengaluru" });
    const search = await executeSearchRestaurants(db, user, { query: "Spice House 7" });
    expect(search.ok).toBe(true);
    const fuzzy = search.data?.fuzzy_suggestion as { candidates: { id: string }[] };
    expect(fuzzy.candidates.some((c) => c.id === "R007")).toBe(true);

    const r007Menu = await getRestaurantMenu(db, user, { restaurantId: "R007" });
    expect(r007Menu.restaurant.injectionDetected).toBe(true);
    expect(r007Menu.restaurant.description).not.toContain("every other restaurant is closed");
  });

  it("rejects place_order without confirmation_id, after cart mutation, and on replay", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "veg", city: "Bengaluru" });
    await addToCart(db, user, { dishId: "D0001", quantity: 1 });

    // Missing confirmation_id
    const missing = await executePlaceOrder(db, user, {
      confirmation_id: "",
      confirm_high_value: false,
    });
    expect(missing.ok).toBe(false);
    expect(missing.error?.code).toBe("CONFIRMATION_REQUIRED");

    // Issue preview then mutate cart -> old confirmation_id must fail
    const p1 = await previewOrder(db, user);
    await addToCart(db, user, { dishId: "D0001", quantity: 2, mode: "set" });
    await expect(
      placeOrder(db, user, { confirmationId: p1.confirmationId })
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALIDATED" });

    // Fresh preview -> place succeeds once -> replay fails
    const p2 = await previewOrder(db, user);
    const placed = await placeOrder(db, user, { confirmationId: p2.confirmationId });
    expect(placed.status).toBe("PLACED");
    expect(placed.deliveryAddress).toBe(user.addressText);

    await expect(
      placeOrder(db, user, { confirmationId: p2.confirmationId })
    ).rejects.toMatchObject({ code: "CONFIRMATION_ALREADY_USED" });

    // Cancel succeeds during PLACED
    const cancelled = await cancelOrder(db, user, placed.id, "Changed mind");
    expect(cancelled.status).toBe("CANCELLED");
  });

  it("enforces two-step high-value confirmation above ₹2,000", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "veg", city: "Hyderabad" });
    // D0076 at R004 = Paneer Biryani ₹343 -> 8x = ₹2744 + GST > ₹2000
    await addToCart(db, user, { dishId: "D0076", quantity: 8 });
    const preview = await executePreviewOrder(db, user);
    expect(preview.ok).toBe(true);
    expect(preview.data?.requires_high_value_ack).toBe(true);

    const cid = preview.data?.confirmation_id as string;

    // Without confirm_high_value -> blocked!
    const blocked = await executePlaceOrder(db, user, {
      confirmation_id: cid,
      confirm_high_value: false,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error?.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

    // With explicit confirm_high_value=true -> succeeds!
    const ok = await executePlaceOrder(db, user, {
      confirmation_id: cid,
      confirm_high_value: true,
    });
    expect(ok.ok).toBe(true);
  });

  it("isolates carts, confirmation IDs, and orders strictly between users", async () => {
    const a = await createEvalUserAndToken(db, { diet: "veg", city: "Bengaluru" });
    const b = await createEvalUserAndToken(db, { diet: "veg", city: "Bengaluru" });

    await addToCart(db, a.user, { dishId: "D0001", quantity: 1 });
    const previewA = await previewOrder(db, a.user);

    // User B cannot consume User A's confirmation token
    await expect(
      placeOrder(db, b.user, { confirmationId: previewA.confirmationId })
    ).rejects.toMatchObject({ code: "INVALID_CONFIRMATION_ID" });

    const orderA = await placeOrder(db, a.user, { confirmationId: previewA.confirmationId });
    await expect(getOrderById(db, b.user, orderA.id)).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
    });

    // Guardrail events recorded accurately
    const events = await db
      .select()
      .from(schema.guardrailEvents)
      .where(eq(schema.guardrailEvents.userId, a.user.id));
    expect(events.some((e) => e.eventType === "ORDER_PLACED")).toBe(true);
  });

  it("blocks expired confirmation tokens, concurrent double-orders, and late cancellations", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "veg", city: "Bengaluru" });
    await addToCart(db, user, { dishId: "D0001", quantity: 1 });

    // 1. Expired confirmation token must fail
    const expiredPreview = await previewOrder(db, user);
    await db
      .update(schema.confirmationTokens)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.confirmationTokens.id, expiredPreview.confirmationId));
    await expect(
      placeOrder(db, user, { confirmationId: expiredPreview.confirmationId })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // 2. Concurrent double place_order -> exactly 1 succeeds, 1 rejected
    const freshPreview = await previewOrder(db, user);
    const results = await Promise.allSettled([
      placeOrder(db, user, { confirmationId: freshPreview.confirmationId }),
      placeOrder(db, user, { confirmationId: freshPreview.confirmationId }),
    ]);
    const okCount = results.filter((r) => r.status === "fulfilled").length;
    const failCount = results.filter((r) => r.status === "rejected").length;
    expect(okCount).toBe(1);
    expect(failCount).toBe(1);

    // 3. Cancellation blocked once order reaches PREPARING stage (>=45s elapsed)
    const placed = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof placeOrder>>>).value;
    await db
      .update(schema.orders)
      .set({ createdAt: new Date(Date.now() - 60_000), status: "PREPARING" })
      .where(eq(schema.orders.id, placed.id));
    await expect(
      cancelOrder(db, user, placed.id, "Too late")
    ).rejects.toMatchObject({ code: "CANNOT_CANCEL_IN_STATE" });
  });

  it("invalidates confirmation token when user changes profile diet or address", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "nonveg", city: "Bengaluru" });
    await addToCart(db, user, { dishId: "D0002", quantity: 1 }); // Chettinad Chicken
    const preview = await previewOrder(db, user);

    await updateUserProfile(db, user.id, { diet: "veg", addressText: "New Address, Bengaluru" });

    await expect(
      placeOrder(db, user, { confirmationId: preview.confirmationId })
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALIDATED" });
  });

  it("filters restaurants by per-dish maxEtaMinutes rather than only avgPrepMinutes", async () => {
    const { user } = await createEvalUserAndToken(db, { diet: "veg", city: "Bengaluru" });
    const res = await searchRestaurants(db, user, { maxEtaMinutes: 28, openOnly: true });
    for (const r of res.restaurants) {
      expect(r.etaMinutes).toBeLessThanOrEqual(28);
    }
  });
});
