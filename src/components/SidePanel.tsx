"use client";

import { AlertTriangle, Lock, Minus, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  CartDTO,
  GuardrailEventDTO,
  OrderDTO,
  OrderPreviewDTO,
} from "@/lib/types";
import { DietMark } from "./DietMark";
import { OrderTrackerCard } from "./OrderTrackerCard";

interface ActiveConfirmationMeta {
  id: string;
  cartHashPrefix: string;
  totalAmount: number;
  requiresHighValueAck: boolean;
  expiresAt: string;
}

interface SidePanelProps {
  activeTab: "cart" | "shield" | "orders";
  onTabChange: (tab: "cart" | "shield" | "orders") => void;
  cart: CartDTO | null;
  orders: OrderDTO[];
  guardrails: GuardrailEventDTO[];
  activeConfirmation: ActiveConfirmationMeta | null;
  onRefreshAll: () => Promise<void>;
  onOrderPlaced: (order: OrderDTO) => void;
}

export function SidePanel({
  activeTab,
  onTabChange,
  cart,
  orders,
  guardrails,
  activeConfirmation,
  onRefreshAll,
  onOrderPlaced,
}: SidePanelProps) {
  const [preview, setPreview] = useState<OrderPreviewDTO | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!cart || cart.items.length === 0) {
      setPreview(null);
      setHighValueAck(false);
    }
  }, [cart?.items.length, cart?.bill.total]);

  async function updateQuantity(dishId: string, nextQty: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dishId, quantity: Math.max(0, nextQty), mode: "set" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not update cart.");
        return;
      }
      setPreview(null);
      setHighValueAck(false);
      await onRefreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleClearCart() {
    setBusy(true);
    setError(null);
    try {
      await fetch("/api/v1/cart", { method: "DELETE" });
      setPreview(null);
      setHighValueAck(false);
      await onRefreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewOrder() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/orders/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Unable to preview order.");
        return;
      }
      setPreview(data.preview);
      setHighValueAck(false);
      await onRefreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handlePlaceOrder() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          confirmHighValue: preview.requiresHighValueAck ? highValueAck : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not place order.");
        return;
      }
      setPreview(null);
      setHighValueAck(false);
      onOrderPlaced(data.order);
      onTabChange("orders");
      await onRefreshAll();
    } finally {
      setBusy(false);
    }
  }

  const blockedCount = guardrails.filter((e) => e.severity === "blocked").length;
  const activeConfExpiry = preview?.expiresAt ?? activeConfirmation?.expiresAt ?? null;
  const remainingSec = activeConfExpiry
    ? Math.max(0, Math.floor((new Date(activeConfExpiry).getTime() - nowMs) / 1000))
    : 0;
  const formatTtl = (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <aside className="flex flex-col h-full bg-white border-l border-[#e8e5df]">
      {/* Minimal Underline Tabs */}
      <div className="flex px-4 pt-3 border-b border-[#e8e5df] gap-5">
        {(
          [
            ["cart", "Cart", cart?.bill.itemCount ?? 0],
            ["shield", "Safety", blockedCount],
            ["orders", "Orders", orders.length],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => onTabChange(key)}
            className={`pb-2.5 text-xs font-medium border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === key
                ? "border-[#171717] text-[#171717]"
                : "border-transparent text-[#8c8880] hover:text-[#171717]"
            }`}
          >
            {label}
            {count > 0 && (
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                  key === "shield"
                    ? "bg-[#fef2f2] text-[#b91c1c]"
                    : "bg-[#f4f3ef] text-[#5f5c56]"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === "cart" && (
          <>
            {error && (
              <div className="p-2.5 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-xs text-[#b91c1c]">
                {error}
              </div>
            )}

            {!cart || cart.items.length === 0 ? (
              <div className="py-16 text-center space-y-1.5">
                <p className="text-sm font-medium text-[#171717]">Your cart is empty</p>
                <p className="text-xs text-[#8c8880] max-w-[200px] mx-auto">
                  Add dishes through Genie to review your bill and place an order.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#f0ede8]">
                  <div>
                    <p className="font-semibold text-sm text-[#171717]">
                      {cart.restaurantName}
                    </p>
                    <p className="text-xs text-[#8c8880] mt-0.5">
                      {cart.restaurantCity} · ~{cart.etaMinutes ?? "--"} min delivery
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearCart}
                    disabled={busy}
                    title="Clear cart"
                    className="p-1.5 rounded-md text-[#8c8880] hover:text-[#b91c1c] hover:bg-[#fef2f2] transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-3">
                  {cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <div className="mt-1">
                          <DietMark type={item.jainFriendly ? "jain" : item.vegType} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[#171717] truncate">
                            {item.dishName}
                          </p>
                          <p className="text-[11px] text-[#8c8880]">
                            ₹{item.unitPrice} · Spice {item.spiceLevel}/5
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center border border-[#e0dcd4] rounded-md overflow-hidden bg-white">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => updateQuantity(item.dishId, item.quantity - 1)}
                            className="p-1 hover:bg-[#f4f3ef] text-[#5f5c56] cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2 text-xs font-medium text-[#171717]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => updateQuantity(item.dishId, item.quantity + 1)}
                            className="p-1 hover:bg-[#f4f3ef] text-[#5f5c56] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="text-xs font-medium text-[#171717] w-11 text-right">
                          ₹{item.lineTotal}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {cart.warnings.map((w, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 p-2.5 rounded-lg bg-[#fffbeb] border border-[#fde68a] text-xs text-[#92400e]"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}

                <div className="pt-3 border-t border-[#f0ede8] space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#5f5c56]">
                    <span>Item total</span>
                    <span>₹{cart.bill.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-[#5f5c56]">
                    <span>
                      Delivery fee {cart.bill.deliveryFee === 0 ? "(free ≥₹399)" : ""}
                    </span>
                    <span>₹{cart.bill.deliveryFee}</span>
                  </div>
                  <div className="flex justify-between text-[#5f5c56]">
                    <span>Taxes &amp; GST (5%)</span>
                    <span>₹{cart.bill.taxes}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-sm text-[#171717] pt-2 border-t border-[#f0ede8]">
                    <span>To pay</span>
                    <span>₹{cart.bill.total}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[#15803d]">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Checked for {cart.verifiedSafeForDiet} diet
                    {cart.verifiedNoAllergens.length > 0 &&
                      ` & no ${cart.verifiedNoAllergens.join(", ")}`}
                  </span>
                </div>

                {!preview ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePreviewOrder}
                    className="w-full py-2.5 rounded-lg bg-[#171717] hover:bg-[#2b2b2b] text-white text-xs font-medium transition cursor-pointer disabled:opacity-60"
                  >
                    {busy ? "Preparing preview…" : "Review & place order"}
                  </button>
                ) : (
                  <div className="p-3 rounded-xl border border-[#e0dcd4] bg-[#fafaf8] space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#171717] flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-[#5f5c56]" />
                        Confirmation lock
                      </span>
                      <span className="font-mono text-[11px] text-[#5f5c56]">
                        {formatTtl(remainingSec)} left
                      </span>
                    </div>
                    <p className="text-[10px] font-mono text-[#8c8880] break-all">
                      {preview.confirmationId}
                    </p>

                    {preview.requiresHighValueAck && (
                      <label className="flex items-start gap-2 p-2 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-[11px] text-[#991b1b] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={highValueAck}
                          onChange={(e) => setHighValueAck(e.target.checked)}
                          className="mt-0.5 accent-[#b91c1c]"
                        />
                        <span>
                          Confirm high-value order of <strong>₹{preview.bill.total}</strong>{" "}
                          (above ₹2,000).
                        </span>
                      </label>
                    )}

                    <button
                      type="button"
                      disabled={
                        busy ||
                        remainingSec <= 0 ||
                        (preview.requiresHighValueAck && !highValueAck)
                      }
                      onClick={handlePlaceOrder}
                      className="w-full py-2.5 rounded-lg bg-[#d93829] hover:bg-[#be2f21] text-white text-xs font-medium transition cursor-pointer disabled:opacity-45"
                    >
                      {busy ? "Placing order…" : `Confirm & pay ₹${preview.bill.total}`}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {activeTab === "shield" && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl border border-[#e8e5df] bg-[#fafaf8] space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#171717] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#5f5c56]" />
                  Checkout token
                </span>
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                    activeConfirmation && remainingSec > 0
                      ? "bg-[#f0fdf4] text-[#15803d]"
                      : "bg-[#eae7e1] text-[#5f5c56]"
                  }`}
                >
                  {activeConfirmation && remainingSec > 0
                    ? `Active · ${formatTtl(remainingSec)}`
                    : "None"}
                </span>
              </div>
              {activeConfirmation && remainingSec > 0 ? (
                <p className="text-[11px] font-mono text-[#5f5c56]">
                  hash {activeConfirmation.cartHashPrefix}… · ₹{activeConfirmation.totalAmount}
                </p>
              ) : (
                <p className="text-xs text-[#8c8880]">
                  Orders cannot be placed without a cart-hash confirmation token from{" "}
                  <code>preview_order</code>.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-medium text-[#8c8880] uppercase tracking-wider">
                Audit log
              </p>
              {guardrails.length === 0 ? (
                <p className="text-xs text-[#8c8880] py-6 text-center">
                  Blocked dishes and quarantined restaurant text will appear here.
                </p>
              ) : (
                <div className="divide-y divide-[#f0ede8] border border-[#e8e5df] rounded-xl overflow-hidden">
                  {guardrails.map((ev) => (
                    <div key={ev.id} className="p-3 bg-white text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-mono text-[10px] font-medium ${
                            ev.severity === "blocked"
                              ? "text-[#b91c1c]"
                              : ev.severity === "warning"
                              ? "text-[#b45309]"
                              : "text-[#15803d]"
                          }`}
                        >
                          {ev.eventType}
                        </span>
                        <span className="font-mono text-[10px] text-[#8c8880]">
                          {ev.toolName}
                        </span>
                      </div>
                      <p className="text-[#5f5c56] leading-snug">{ev.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "orders" && (
          <div className="space-y-3">
            {orders.length === 0 ? (
              <div className="py-16 text-center space-y-1.5">
                <p className="text-sm font-medium text-[#171717]">No orders yet</p>
                <p className="text-xs text-[#8c8880]">
                  Active orders update live here as they move through the kitchen.
                </p>
              </div>
            ) : (
              orders.map((order) => (
                <OrderTrackerCard
                  key={order.id}
                  initialOrder={order}
                  onUpdated={() => void onRefreshAll()}
                />
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
