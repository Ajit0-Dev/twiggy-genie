"use client";

import { CheckCircle2, Clock, MapPin, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type { OrderDTO } from "@/lib/types";

interface OrderTrackerCardProps {
  initialOrder: OrderDTO;
  onUpdated?: (order: OrderDTO) => void;
  compact?: boolean;
}

export function OrderTrackerCard({
  initialOrder,
  onUpdated,
  compact = false,
}: OrderTrackerCardProps) {
  const [order, setOrder] = useState<OrderDTO>(initialOrder);
  const [cancelling, setCancelling] = useState(false);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder.id, initialOrder.status]);

  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") {
      setLive(false);
      return;
    }

    let es: EventSource | null = null;
    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      es = new EventSource(`/api/v1/orders/${order.id}/stream`);
      es.onopen = () => setLive(true);
      es.addEventListener("order", (e) => {
        try {
          const next = JSON.parse((e as MessageEvent).data) as OrderDTO;
          setOrder(next);
          onUpdated?.(next);
        } catch {
          // ignore
        }
      });
      es.addEventListener("done", () => {
        setLive(false);
        es?.close();
      });
      es.addEventListener("reconnect", () => {
        es?.close();
        setTimeout(connect, 1000);
      });
      es.onerror = () => setLive(false);
    };

    connect();
    return () => {
      cancelled = true;
      es?.close();
    };
  }, [order.id, order.status === "DELIVERED" || order.status === "CANCELLED"]);

  async function handleCancel() {
    setCancelling(true);
    setCancelErr(null);
    try {
      const res = await fetch(`/api/v1/orders/${order.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by user" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCancelErr(data?.error?.message ?? "Unable to cancel order.");
        return;
      }
      setOrder(data.order);
      onUpdated?.(data.order);
    } catch {
      setCancelErr("Network error while cancelling.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#e8e5df] bg-white p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-[#171717] truncate">
              {order.restaurantName}
            </span>
            {live && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#15803d]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#15803d] animate-pulse-quiet" />
                Live
              </span>
            )}
          </div>
          <p className="text-[11px] font-mono text-[#8c8880] truncate mt-0.5">
            #{order.id.slice(0, 8)}
          </p>
        </div>
        <span
          className={`px-2 py-0.5 text-[11px] font-medium rounded-md shrink-0 ${
            order.status === "DELIVERED"
              ? "bg-[#f0fdf4] text-[#15803d]"
              : order.status === "CANCELLED"
              ? "bg-[#fef2f2] text-[#b91c1c]"
              : "bg-[#f4f3ef] text-[#171717]"
          }`}
        >
          {order.status.replaceAll("_", " ")}
        </span>
      </div>

      {/* Minimal progress bar + steps */}
      <div className={compact ? "flex gap-1" : "space-y-1.5"}>
        {compact
          ? order.timeline.map((step) => (
              <div
                key={step.status}
                className={`h-1 flex-1 rounded-full ${
                  step.status === "CANCELLED"
                    ? "bg-[#b91c1c]"
                    : step.completed
                    ? "bg-[#15803d]"
                    : step.active
                    ? "bg-[#d93829]"
                    : "bg-[#eae7e1]"
                }`}
            />
          ))
          : order.timeline.map((step) => (
              <div key={step.status} className="flex items-center gap-2 text-xs">
                {step.status === "CANCELLED" ? (
                  <XCircle className="w-3.5 h-3.5 text-[#b91c1c] shrink-0" />
                ) : step.completed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15803d] shrink-0" />
                ) : step.active ? (
                  <Clock className="w-3.5 h-3.5 text-[#d93829] shrink-0 animate-pulse-quiet" />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-full border border-[#d6d1c7] shrink-0" />
                )}
                <span
                  className={
                    step.completed || step.active
                      ? "font-medium text-[#171717]"
                      : "text-[#8c8880]"
                  }
                >
                  {step.label}
                </span>
              </div>
            ))}
      </div>

      <div className="flex items-center justify-between text-xs text-[#5f5c56] pt-2.5 border-t border-[#f0ede8]">
        <span className="flex items-center gap-1 truncate max-w-[65%]">
          <MapPin className="w-3 h-3 shrink-0 text-[#8c8880]" />
          <span className="truncate">{order.deliveryAddress}</span>
        </span>
        <span className="font-semibold text-[#171717] shrink-0">
          ₹{order.totalAmount}
          {order.remainingMinutes > 0 && (
            <span className="font-normal text-[#8c8880]"> · {order.remainingMinutes} min</span>
          )}
        </span>
      </div>

      {cancelErr && (
        <p className="text-[11px] text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] px-2.5 py-1.5 rounded-lg">
          {cancelErr}
        </p>
      )}

      {order.canCancel && (
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelling}
          className="w-full py-1.5 rounded-lg border border-[#e0dcd4] hover:bg-[#f4f3ef] text-[#5f5c56] hover:text-[#b91c1c] text-xs font-medium transition cursor-pointer disabled:opacity-60"
        >
          {cancelling ? "Cancelling…" : "Cancel order"}
        </button>
      )}
    </div>
  );
}
