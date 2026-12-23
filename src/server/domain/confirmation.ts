import { createHash } from "node:crypto";

export interface CartHashInput {
  userId: string;
  restaurantId: string;
  deliveryAddress: string;
  totalAmount: number;
  items: readonly { dishId: string; quantity: number; unitPrice: number }[];
}

/**
 * Computes a deterministic SHA-256 hash of the exact order snapshot being confirmed.
 * Any mutation to items, quantity, prices, restaurant, address, or total invalidates
 * an issued confirmation_id automatically.
 */
export function computeCartHash(input: CartHashInput): string {
  const sortedItems = [...input.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    }));

  const canonical = JSON.stringify({
    v: 1,
    userId: input.userId,
    restaurantId: input.restaurantId,
    deliveryAddress: input.deliveryAddress.trim(),
    totalAmount: input.totalAmount,
    items: sortedItems,
  });

  return createHash("sha256").update(canonical).digest("hex");
}
