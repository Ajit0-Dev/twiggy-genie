import {
  CANCELLABLE_STATUSES,
  getOrderStageThresholdsSec,
  type OrderStatus,
} from "@/lib/constants";
import type { OrderStageEvent } from "@/lib/types";

const LIFECYCLE_FLOW: { status: OrderStatus; label: string }[] = [
  { status: "PLACED", label: "Order Placed" },
  { status: "ACCEPTED", label: "Restaurant Accepted" },
  { status: "PREPARING", label: "Preparing Food" },
  { status: "OUT_FOR_DELIVERY", label: "Out for Delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

/**
 * Pure, serverless-safe order status simulator.
 * Derives the current lifecycle status from createdAt timestamps rather than
 * fragile in-memory setTimeout/setInterval timers.
 */
export function computeSimulatedOrderStatus(
  createdAt: Date,
  currentPersistedStatus: OrderStatus,
  now = new Date()
): { status: OrderStatus; changed: boolean; elapsedSec: number } {
  if (currentPersistedStatus === "CANCELLED" || currentPersistedStatus === "DELIVERED") {
    return {
      status: currentPersistedStatus,
      changed: false,
      elapsedSec: Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 1000)),
    };
  }

  const thresholds = getOrderStageThresholdsSec();
  const elapsedSec = Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 1000));

  let computed: OrderStatus = "PLACED";
  if (elapsedSec >= thresholds.delivered) {
    computed = "DELIVERED";
  } else if (elapsedSec >= thresholds.outForDelivery) {
    computed = "OUT_FOR_DELIVERY";
  } else if (elapsedSec >= thresholds.preparing) {
    computed = "PREPARING";
  } else if (elapsedSec >= thresholds.accepted) {
    computed = "ACCEPTED";
  }

  const flowIndex = (s: OrderStatus) => LIFECYCLE_FLOW.findIndex((step) => step.status === s);
  if (flowIndex(computed) < flowIndex(currentPersistedStatus)) {
    return { status: currentPersistedStatus, changed: false, elapsedSec };
  }

  return {
    status: computed,
    changed: computed !== currentPersistedStatus,
    elapsedSec,
  };
}

export function buildOrderTimeline(
  createdAt: Date,
  status: OrderStatus,
  cancelledAt?: Date | null
): OrderStageEvent[] {
  const thresholds = getOrderStageThresholdsSec();
  const offsets: Record<string, number> = {
    PLACED: 0,
    ACCEPTED: thresholds.accepted,
    PREPARING: thresholds.preparing,
    OUT_FOR_DELIVERY: thresholds.outForDelivery,
    DELIVERED: thresholds.delivered,
  };

  if (status === "CANCELLED") {
    return [
      {
        status: "PLACED",
        label: "Order Placed",
        reachedAt: createdAt.toISOString(),
        completed: true,
        active: false,
      },
      {
        status: "CANCELLED",
        label: "Order Cancelled",
        reachedAt: (cancelledAt ?? createdAt).toISOString(),
        completed: true,
        active: true,
      },
    ];
  }

  const currentIdx = LIFECYCLE_FLOW.findIndex((s) => s.status === status);
  return LIFECYCLE_FLOW.map((step, idx) => {
    const reached = idx <= currentIdx;
    return {
      status: step.status,
      label: step.label,
      reachedAt: reached
        ? new Date(createdAt.getTime() + (offsets[step.status] ?? 0) * 1000).toISOString()
        : null,
      completed: idx < currentIdx || (status === "DELIVERED" && idx === currentIdx),
      active: idx === currentIdx && status !== "DELIVERED",
    };
  });
}

export function computeRemainingMinutes(
  createdAt: Date,
  etaMinutes: number,
  status: OrderStatus,
  now = new Date()
): number {
  if (status === "DELIVERED" || status === "CANCELLED") return 0;
  const elapsedMinutes = (now.getTime() - createdAt.getTime()) / 60_000;
  return Math.max(1, Math.ceil(etaMinutes - elapsedMinutes));
}

export function canCancelStatus(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.includes(status);
}
