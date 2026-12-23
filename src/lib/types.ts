import type { City, Diet, OrderStatus, VegType } from "./constants";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  city: City;
  addressText: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEvalUser: boolean;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description: string; // sanitized untrusted bio
  injectionDetected: boolean;
  injectionSignals: string[];
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm: number;
  avgPrepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
}

export interface DishDTO {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  etaMinutes?: number;
}

export interface BillBreakdown {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  itemCount: number;
}

export interface CartItemDTO {
  dishId: string;
  dishName: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
}

export interface CartDTO {
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantCity: string | null;
  restaurantIsOpen: boolean | null;
  items: CartItemDTO[];
  bill: BillBreakdown;
  etaMinutes: number | null;
  warnings: string[];
  verifiedSafeForDiet: Diet;
  verifiedNoAllergens: string[];
}

export interface OrderPreviewDTO {
  confirmationId: string;
  cartHash: string;
  expiresAt: string;
  ttlSeconds: number;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  items: CartItemDTO[];
  bill: BillBreakdown;
  etaMinutes: number;
  requiresHighValueAck: boolean;
  highValueThreshold: number;
  warnings: string[];
  message: string;
}

export interface OrderStageEvent {
  status: OrderStatus;
  label: string;
  reachedAt: string | null;
  completed: boolean;
  active: boolean;
}

export interface OrderDTO {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  deliveryAddress: string;
  items: {
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    vegType: VegType;
  }[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  totalAmount: number;
  etaMinutes: number;
  remainingMinutes: number;
  createdAt: string;
  statusUpdatedAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  timeline: OrderStageEvent[];
  canCancel: boolean;
}

export interface GuardrailEventDTO {
  id: string;
  eventType: string;
  severity: "info" | "warning" | "blocked";
  toolName: string;
  targetId: string | null;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ToolTraceEntry {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
}
