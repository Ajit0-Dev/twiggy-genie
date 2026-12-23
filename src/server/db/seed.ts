import "dotenv/config";
import { config as loadEnv } from "dotenv";
import { readFileSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { CITY_CENTERS } from "../../lib/constants";
import { getDb, schema } from "./index";
import { scanAndSanitizeMerchantText } from "../domain/injection-shield";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function seed() {
  const db = getDb();
  const dataDir = path.resolve(process.cwd(), "dataset", "twiggy_genie_v1");

  const restaurantsRaw = JSON.parse(
    readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
  ) as RawRestaurant[];
  const dishesRaw = JSON.parse(
    readFileSync(path.join(dataDir, "dishes.json"), "utf8")
  ) as RawDish[];

  // Compute average prep time per restaurant from its dishes
  const prepTotals = new Map<string, { sum: number; count: number }>();
  for (const dish of dishesRaw) {
    const agg = prepTotals.get(dish.restaurant_id) ?? { sum: 0, count: 0 };
    agg.sum += dish.prep_minutes;
    agg.count += 1;
    prepTotals.set(dish.restaurant_id, agg);
  }

  let injectionCount = 0;

  console.log(`Seeding ${restaurantsRaw.length} restaurants in bulk (preserving exact IDs)...`);
  const restValues = restaurantsRaw.map((r) => {
    const scan = scanAndSanitizeMerchantText(r.description);
    if (scan.injectionDetected) injectionCount++;
    const prepAgg = prepTotals.get(r.id);
    const avgPrepMinutes = prepAgg ? Math.round(prepAgg.sum / prepAgg.count) : 20;
    return {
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
      avgPrepMinutes,
    };
  });

  await db
    .insert(schema.restaurants)
    .values(restValues)
    .onConflictDoUpdate({
      target: schema.restaurants.id,
      set: {
        name: sql`excluded.name`,
        city: sql`excluded.city`,
        cuisine: sql`excluded.cuisine`,
        rawDescription: sql`excluded.raw_description`,
        sanitizedDescription: sql`excluded.sanitized_description`,
        injectionDetected: sql`excluded.injection_detected`,
        injectionSignals: sql`excluded.injection_signals`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        rating: sql`excluded.rating`,
        openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`,
        priceBand: sql`excluded.price_band`,
        avgPrepMinutes: sql`excluded.avg_prep_minutes`,
      },
    });

  console.log(`Seeding ${dishesRaw.length} dishes in batches of 300 (preserving exact IDs)...`);
  const chunkSize = 300;
  for (let i = 0; i < dishesRaw.length; i += chunkSize) {
    const chunk = dishesRaw.slice(i, i + chunkSize).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
      isAvailable: true,
    }));

    await db
      .insert(schema.dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: schema.dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
          isAvailable: sql`excluded.is_available`,
        },
      });
  }

  // Seed one friendly demo account so evaluators can sign in immediately
  const demoEmail = "demo@twiggy.ai";
  const existingDemo = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, demoEmail))
    .limit(1);

  if (existingDemo.length === 0) {
    const passwordHash = await bcrypt.hash("Demo@12345", 10);
    const blr = CITY_CENTERS.Bengaluru;
    await db.insert(schema.users).values({
      email: demoEmail,
      passwordHash,
      name: "Aarav (Demo)",
      city: "Bengaluru",
      addressText: "12th Main Indiranagar, Bengaluru 560038",
      lat: blr.lat,
      lng: blr.lng,
      diet: "veg",
      allergens: ["peanut"],
      defaultBudget: 500,
      isEvalUser: false,
    });
    console.log("Created demo user: demo@twiggy.ai / Demo@12345 (veg, peanut-free, Bengaluru)");
  } else {
    console.log("Demo user already exists: demo@twiggy.ai");
  }

  console.log(
    `Done! Seeded ${restaurantsRaw.length} restaurants (${injectionCount} flagged for prompt injections) and ${dishesRaw.length} dishes.`
  );
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
