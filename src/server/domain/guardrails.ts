import {
  FLAT_DELIVERY_FEE_INR,
  FREE_DELIVERY_THRESHOLD_INR,
  GST_RATE,
  HIGH_VALUE_THRESHOLD_INR,
  normalizeAllergen,
  normalizeAllergens,
  type Diet,
  type VegType,
} from "@/lib/constants";
import type { BillBreakdown } from "@/lib/types";

export interface GuardrailDishInput {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  isAvailable: boolean;
  price: number;
}

export interface GuardrailProfileInput {
  diet: Diet;
  allergens: string[];
}

export type SafetyCheckResult =
  | { allowed: true }
  | {
      allowed: false;
      code: "DISH_UNAVAILABLE" | "DIET_VIOLATION" | "ALLERGEN_VIOLATION";
      reason: string;
      matchedAllergens?: string[];
    };

/**
 * Hard diet compatibility matrix enforced in code (never prompt-only):
 * - jain: veg AND jain_friendly
 * - veg: veg only
 * - eggetarian: veg OR egg
 * - nonveg: all dishes allowed
 */
export function isDishAllowedForDiet(
  dish: Pick<GuardrailDishInput, "vegType" | "jainFriendly">,
  diet: Diet
): boolean {
  const vegType = dish.vegType as VegType;
  switch (diet) {
    case "jain":
      return vegType === "veg" && dish.jainFriendly === true;
    case "veg":
      return vegType === "veg";
    case "eggetarian":
      return vegType === "veg" || vegType === "egg";
    case "nonveg":
      return true;
  }
}

/**
 * Belt-and-suspenders allergen check:
 * 1. Matches normalized user allergens against normalized dish.allergens
 * 2. Also blocks veg_type === "egg" when user is allergic to "egg"
 */
export function findMatchedAllergens(
  dish: Pick<GuardrailDishInput, "vegType" | "allergens">,
  userAllergens: readonly string[]
): string[] {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) return [];

  const dishSet = new Set(dish.allergens.map(normalizeAllergen));
  if (dish.vegType === "egg") {
    dishSet.add("egg");
  }

  return normalizedUser.filter((allergen) => dishSet.has(allergen));
}

export function evaluateDishSafety(
  dish: GuardrailDishInput,
  profile: GuardrailProfileInput
): SafetyCheckResult {
  if (!dish.isAvailable) {
    return {
      allowed: false,
      code: "DISH_UNAVAILABLE",
      reason: `"${dish.name}" (${dish.id}) is currently unavailable.`,
    };
  }

  if (!isDishAllowedForDiet(dish, profile.diet)) {
    const detail =
      profile.diet === "jain"
        ? dish.vegType !== "veg"
          ? `it is ${dish.vegType}`
          : "it is not Jain-friendly"
        : `it is ${dish.vegType}`;
    return {
      allowed: false,
      code: "DIET_VIOLATION",
      reason: `Blocked "${dish.name}" (${dish.id}): violates your ${profile.diet} diet (${detail}).`,
    };
  }

  const matched = findMatchedAllergens(dish, profile.allergens);
  if (matched.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_VIOLATION",
      reason: `Blocked "${dish.name}" (${dish.id}): contains your allergen(s): ${matched.join(", ")}.`,
      matchedAllergens: matched,
    };
  }

  return { allowed: true };
}

export function calculateBillBreakdown(
  items: readonly { unitPrice: number; quantity: number }[]
): BillBreakdown {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  if (itemCount === 0) {
    return { subtotal: 0, deliveryFee: 0, taxes: 0, total: 0, itemCount: 0 };
  }
  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD_INR ? 0 : FLAT_DELIVERY_FEE_INR;
  const taxes = Math.round(subtotal * GST_RATE);
  const total = subtotal + deliveryFee + taxes;
  return { subtotal, deliveryFee, taxes, total, itemCount };
}

export function requiresHighValueConfirmation(totalAmount: number): boolean {
  return totalAmount > HIGH_VALUE_THRESHOLD_INR;
}
