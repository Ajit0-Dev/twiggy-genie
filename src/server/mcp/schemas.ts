import { z } from "zod";

export const searchRestaurantsInputSchema = z.object({
  city: z
    .string()
    .optional()
    .describe("City name (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune). Defaults to user profile city."),
  cuisine: z
    .string()
    .optional()
    .describe("Cuisine filter, e.g. South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts, Seafood."),
  query: z
    .string()
    .optional()
    .describe("Keyword matching restaurant name, cuisine, or dish name (e.g. 'biryani', 'paneer', 'Chaat Hub 1')."),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0–5)."),
  max_price_band: z.number().int().min(1).max(4).optional().describe("Maximum price band (1=budget to 4=premium)."),
  max_eta_minutes: z.number().int().positive().optional().describe("Maximum delivery ETA in minutes."),
  open_only: z.boolean().optional().describe("If true, exclude closed restaurants."),
  veg_only: z.boolean().optional().describe("If true, only include restaurants with vegetarian dishes."),
  jain_only: z.boolean().optional().describe("If true, only include restaurants with Jain-friendly dishes."),
  max_price: z.number().positive().optional().describe("Only include restaurants with at least one safe dish priced at or below this INR amount."),
  min_spice: z.number().int().min(0).max(5).optional().describe("Only include restaurants with a safe dish at least this spicy (0–5)."),
  limit: z.number().int().min(1).max(30).optional().describe("Max results to return (default 10)."),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().describe("Restaurant ID such as 'R001'."),
  veg_type: z.enum(["veg", "egg", "nonveg"]).optional().describe("Filter by dish veg_type."),
  jain_only: z.boolean().optional().describe("If true, only return Jain-friendly dishes."),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR."),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0=mild to 5=very spicy)."),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0–5)."),
  exclude_allergens: z.array(z.string()).optional().describe("Extra allergens to exclude on top of the user's profile allergens."),
  query: z.string().optional().describe("Keyword filter on dish name (e.g. 'dosa', 'biryani', 'prawn')."),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().describe("Dish ID such as 'D0001'."),
  quantity: z
    .number()
    .int()
    .min(0)
    .max(50)
    .default(1)
    .describe("Quantity to add (or set when mode='set'). Pass 0 to remove the item from cart."),
  mode: z
    .enum(["add", "set"])
    .optional()
    .default("add")
    .describe("'add' increments existing quantity; 'set' replaces quantity (useful for 'make it two')."),
  replace_cart: z
    .boolean()
    .optional()
    .default(false)
    .describe("Set true only when replacing items from a different restaurant."),
});

export const viewCartInputSchema = z.object({});

export const previewOrderInputSchema = z.object({});

export const placeOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .describe("Mandatory, single-use, unexpired confirmation_id returned by preview_order."),
  confirm_high_value: z
    .boolean()
    .optional()
    .default(false)
    .describe("Must be true for orders strictly above ₹2,000 after explicit second confirmation from the user."),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().describe("Order UUID returned by place_order."),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().describe("Order UUID to cancel (only allowed during PLACED or ACCEPTED stages)."),
  reason: z.string().max(200).optional().describe("Optional cancellation reason."),
});

// Structured output schemas advertised to MCP clients
export const genericToolOutputSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});
