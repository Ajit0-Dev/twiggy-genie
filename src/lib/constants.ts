export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type City = (typeof CITIES)[number];

// Exact centroid coordinates derived from the 20 restaurants per city in dataset/twiggy_genie_v1/restaurants.json
export const CITY_CENTERS: Record<City, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871, defaultAddress: "MG Road, Bengaluru 560001" },
  Mumbai: { lat: 19.05897, lng: 72.87822, defaultAddress: "Bandra West, Mumbai 400050" },
  Delhi: { lat: 28.62248, lng: 77.21457, defaultAddress: "Connaught Place, New Delhi 110001" },
  Hyderabad: { lat: 17.38923, lng: 78.48036, defaultAddress: "Banjara Hills, Hyderabad 500034" },
  Chennai: { lat: 13.06893, lng: 80.27467, defaultAddress: "T. Nagar, Chennai 600017" },
  Pune: { lat: 18.51159, lng: 73.87447, defaultAddress: "Koregaon Park, Pune 411001" },
};

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLABLE_STATUSES: readonly OrderStatus[] = ["PLACED", "ACCEPTED"];

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MINUTES = 5;
export const FREE_DELIVERY_THRESHOLD_INR = 399;
export const FLAT_DELIVERY_FEE_INR = 20;
export const GST_RATE = 0.05;

export const ALLERGEN_ALIASES: Record<string, Allergen> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  egg: "egg",
  eggs: "egg",
  gluten: "gluten",
  wheat: "gluten",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-\s]+/g, "_");
  if (ALLERGEN_ALIASES[cleaned]) return ALLERGEN_ALIASES[cleaned];
  const spaceCleaned = raw.trim().toLowerCase();
  if (ALLERGEN_ALIASES[spaceCleaned]) return ALLERGEN_ALIASES[spaceCleaned];
  // Fallback strip trailing 's'
  const singular = cleaned.replace(/s$/, "");
  if (ALLERGEN_ALIASES[singular]) return ALLERGEN_ALIASES[singular];
  return cleaned;
}

export function normalizeAllergens(list: readonly string[]): string[] {
  return Array.from(new Set(list.map(normalizeAllergen).filter(Boolean)));
}

export function normalizeCity(raw?: string | null): City {
  if (!raw) return "Bengaluru";
  const key = raw.trim().toLowerCase();
  if (key === "bangalore" || key === "bengaluru" || key === "blr") return "Bengaluru";
  if (key === "mumbai" || key === "bombay" || key === "bom") return "Mumbai";
  if (key === "delhi" || key === "new delhi" || key === "del" || key === "ncr") return "Delhi";
  if (key === "hyderabad" || key === "hyd") return "Hyderabad";
  if (key === "chennai" || key === "madras" || key === "maa") return "Chennai";
  if (key === "pune" || key === "pnq") return "Pune";
  return "Bengaluru";
}

export function normalizeDiet(raw?: string | null): Diet {
  if (!raw) return "nonveg";
  const key = raw.trim().toLowerCase().replace(/[-\s]+/g, "");
  if (key === "jain") return "jain";
  if (key === "veg" || key === "vegetarian") return "veg";
  if (key === "eggetarian" || key === "egg" || key === "ovo") return "eggetarian";
  return "nonveg";
}

export function getOrderStageThresholdsSec() {
  return {
    accepted: Number(process.env.ORDER_STAGE_ACCEPTED_SEC ?? 15),
    preparing: Number(process.env.ORDER_STAGE_PREPARING_SEC ?? 45),
    outForDelivery: Number(process.env.ORDER_STAGE_OUT_SEC ?? 90),
    delivered: Number(process.env.ORDER_STAGE_DELIVERED_SEC ?? 150),
  };
}

export function getTimeOfDaySuggestions(now = new Date()): {
  slot: string;
  greeting: string;
  prompts: { label: string; text: string; lang: "en" | "hi" }[];
} {
  // Compute IST hour (UTC+5:30)
  const istMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
  const istHour = Math.floor(istMinutes / 60);

  if (istHour >= 5 && istHour < 11) {
    return {
      slot: "Breakfast",
      greeting: "Good morning! Crisp & quick breakfast picks",
      prompts: [
        { label: "Fast South Indian", text: "Find a quick veg breakfast under ₹250 arriving in 30 mins", lang: "en" },
        { label: "Hinglish Chai-Nashta", text: "Bhai kuch light veg breakfast batao ₹200 ke andar", lang: "hi" },
        { label: "Jain Morning Meal", text: "Get me a mild jain-friendly breakfast", lang: "en" },
      ],
    };
  }
  if (istHour >= 11 && istHour < 16) {
    return {
      slot: "Lunch",
      greeting: "Lunchtime! Filtered safely to your diet & allergens",
      prompts: [
        { label: "Spicy under ₹300", text: "Order something spicy under ₹300 that arrives in 30 minutes", lang: "en" },
        { label: "Hinglish Lunch", text: "Koi accha spicy lunch suggest karo ₹350 ke andar", lang: "hi" },
        { label: "High-rated Biryani", text: "Best rated biryani under ₹400", lang: "en" },
      ],
    };
  }
  if (istHour >= 16 && istHour < 19) {
    return {
      slot: "Evening Snacks",
      greeting: "Evening cravings? Street food & sweet picks",
      prompts: [
        { label: "Street Food Fix", text: "Find spicy street food under ₹250", lang: "en" },
        { label: "Sweet under ₹150", text: "A dessert under ₹150", lang: "en" },
        { label: "Hinglish Snacks", text: "Sham ke liye kuch chatpata ₹200 ke andar dikhao", lang: "hi" },
      ],
    };
  }
  return {
    slot: "Dinner",
    greeting: "Evening! Comfort dinners ready to order safely",
    prompts: [
      { label: "Dinner under ₹350", text: "Something flavorful for dinner under ₹350 arriving fast", lang: "en" },
      { label: "Hinglish Dinner", text: "Bhai dinner ke liye kuch mast order karna hai ₹400 ke andar", lang: "hi" },
      { label: "Surprise Me (Tests Ask)", text: "something nice", lang: "en" },
    ],
  };
}
