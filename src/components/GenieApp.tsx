"use client";

import {
  ArrowUp,
  LogOut,
  Plus,
  Plug,
  Settings,
  ShoppingBag,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getTimeOfDaySuggestions } from "@/lib/constants";
import type {
  CartDTO,
  GuardrailEventDTO,
  OrderDTO,
  PublicUser,
  ToolTraceEntry,
} from "@/lib/types";
import { AuthGate } from "./AuthGate";
import { ConnectMcpModal } from "./ConnectMcpModal";
import { DietMark } from "./DietMark";
import { OrderTrackerCard } from "./OrderTrackerCard";
import { ProfileModal } from "./ProfileModal";
import { SidePanel } from "./SidePanel";
import { ToolCallTrace } from "./ToolCallTrace";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls: ToolTraceEntry[];
  embeddedOrder?: OrderDTO;
}

interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

interface PreferenceSummary {
  totalOrders: number;
  favoriteRestaurant: { id: string; name: string; count: number } | null;
  topDishes: { dishId: string; dishName: string; restaurantName: string; count: number }[];
}

function renderSimpleMarkdown(text: string) {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const isBullet = /^\s*[-*•]\s+/.test(line);
    const cleaned = isBullet ? line.replace(/^\s*[-*•]\s+/, "") : line;

    const tokens = cleaned.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    const children = tokens.map((tok, j) => {
      if (tok.startsWith("**") && tok.endsWith("**")) {
        return (
          <strong key={j} className="font-semibold text-[#171717]">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith("`") && tok.endsWith("`")) {
        return (
          <code
            key={j}
            className="px-1 py-0.5 rounded bg-[#f4f3ef] text-[#171717] text-[11px] font-mono"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <span key={j}>{tok}</span>;
    });

    if (isBullet) {
      return (
        <div key={i} className="flex gap-2 pl-1 my-0.5">
          <span className="text-[#8c8880]">•</span>
          <span>{children}</span>
        </div>
      );
    }

    if (!cleaned.trim()) return <div key={i} className="h-2" />;
    return (
      <p key={i} className="leading-relaxed">
        {children}
      </p>
    );
  });
}

export function GenieApp() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [preferences, setPreferences] = useState<PreferenceSummary | null>(null);

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);

  const [cart, setCart] = useState<CartDTO | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [guardrails, setGuardrails] = useState<GuardrailEventDTO[]>([]);
  const [activeConfirmation, setActiveConfirmation] = useState<{
    id: string;
    cartHashPrefix: string;
    totalAmount: number;
    requiresHighValueAck: boolean;
    expiresAt: string;
  } | null>(null);

  const [rightTab, setRightTab] = useState<"cart" | "shield" | "orders">("cart");
  const [mobilePane, setMobilePane] = useState<"chat" | "panel">("chat");
  const [mcpOpen, setMcpOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const tod = useMemo(() => getTimeOfDaySuggestions(), []);

  const refreshData = useCallback(async () => {
    const [cartRes, ordersRes, guardRes, convRes, meRes] = await Promise.all([
      fetch("/api/v1/cart"),
      fetch("/api/v1/orders"),
      fetch("/api/v1/guardrails"),
      fetch("/api/v1/conversations"),
      fetch("/api/auth/me"),
    ]);

    if (cartRes.ok) {
      const d = await cartRes.json();
      setCart(d.cart);
    }
    if (ordersRes.ok) {
      const d = await ordersRes.json();
      setOrders(d.orders ?? []);
    }
    if (guardRes.ok) {
      const d = await guardRes.json();
      setGuardrails(d.events ?? []);
      setActiveConfirmation(d.activeConfirmation ?? null);
    }
    if (convRes.ok) {
      const d = await convRes.json();
      setConversations(d.conversations ?? []);
    }
    if (meRes.ok) {
      const d = await meRes.json();
      if (d.preferences) setPreferences(d.preferences);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          setPreferences(data.preferences ?? null);
          await refreshData();
        }
      } finally {
        setBooting(false);
      }
    })();
  }, [refreshData]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  async function loadConversation(id: string) {
    const res = await fetch(`/api/v1/conversations/${id}`);
    if (!res.ok) return;
    const data = await res.json();
    setConversationId(id);
    setMessages(
      (data.messages ?? []).map((m: ChatMessage) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolCalls: (m.toolCalls ?? []) as ToolTraceEntry[],
      }))
    );
    setMobilePane("chat");
  }

  function startNewChat() {
    setConversationId(null);
    setMessages([]);
    setMobilePane("chat");
  }

  async function sendMessage(textRaw: string) {
    const text = textRaw.trim();
    if (!text || streaming) return;

    setInput("");
    setStreaming(true);

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text, toolCalls: [] },
      { id: assistantMsgId, role: "assistant", content: "", toolCalls: [] },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message: text }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                ...m,
                content:
                  errData?.error?.message ?? "Something went wrong sending your message.",
              }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const ev = JSON.parse(jsonStr) as {
              type: string;
              conversationId?: string;
              text?: string;
              entry?: ToolTraceEntry;
              message?: string;
            };

            if (ev.type === "conversation" && ev.conversationId) {
              setConversationId(ev.conversationId);
            } else if (ev.type === "text-delta" && ev.text) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: m.content + ev.text } : m
                )
              );
            } else if (ev.type === "tool" && ev.entry) {
              const entry = ev.entry;
              const resultObj = entry.result as
                | { ok?: boolean; data?: { order?: OrderDTO } }
                | undefined;
              const embeddedOrder =
                resultObj?.ok &&
                  (entry.toolName === "place_order" || entry.toolName === "track_order")
                  ? resultObj.data?.order
                  : undefined;

              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                      ...m,
                      toolCalls: [...m.toolCalls, entry],
                      ...(embeddedOrder ? { embeddedOrder } : {}),
                    }
                    : m
                )
              );
              void refreshData();
            } else if (ev.type === "error" && ev.message) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: ev.message! } : m
                )
              );
            }
          } catch {
            // ignore partial JSON chunk
          }
        }
      }
    } finally {
      setStreaming(false);
      await refreshData();
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setMessages([]);
    setConversationId(null);
    setCart(null);
    setOrders([]);
    setGuardrails([]);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#fafaf8] flex items-center justify-center text-sm text-[#8c8880]">
        Loading Twiggy…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onAuthenticated={async (authedUser) => {
          setUser(authedUser);
          await refreshData();
        }}
      />
    );
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const lastPreviewTool = lastAssistant?.toolCalls
    .slice()
    .reverse()
    .find((t) => t.toolName === "preview_order");
  const lastPreviewData =
    lastPreviewTool &&
    (
      lastPreviewTool.result as {
        ok?: boolean;
        data?: { requires_high_value_ack?: boolean; bill?: { total: number } };
      }
    )?.ok
      ? (
          lastPreviewTool.result as {
            data?: { requires_high_value_ack?: boolean; bill?: { total: number } };
          }
        ).data
      : undefined;
  const showQuickConfirm =
    !streaming &&
    Boolean(activeConfirmation) &&
    Boolean(lastPreviewData) &&
    cart &&
    cart.items.length > 0;

  return (
    <div className="h-screen flex flex-col lg:grid lg:grid-cols-[248px_1fr_340px] bg-[#fafaf8] overflow-hidden">
      {/* Mobile Header */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-[#e8e5df]">
        <span className="text-base font-bold tracking-tight text-[#171717]">
          twiggy<span className="text-[#d93829]">.</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMcpOpen(true)}
            className="px-2.5 py-1 rounded-md border border-[#e0dcd4] text-xs font-medium text-[#5f5c56]"
          >
            MCP
          </button>
          <button
            type="button"
            onClick={() => setMobilePane(mobilePane === "chat" ? "panel" : "chat")}
            className="px-2.5 py-1 rounded-md bg-[#171717] text-white text-xs font-medium inline-flex items-center gap-1"
          >
            <ShoppingBag className="w-3 h-3" />
            {mobilePane === "chat" ? `${cart?.bill.itemCount ?? 0}` : "Chat"}
          </button>
        </div>
      </header>

      {/* Left Clean Rail */}
      <aside className="hidden lg:flex flex-col h-full bg-white border-r border-[#e8e5df] p-4 gap-4 overflow-y-auto">
        <div className="flex items-center justify-between px-1 pt-0.5">
          <span className="text-lg font-bold tracking-tight text-[#171717]">
            twiggy<span className="text-[#d93829]">.</span>
          </span>
          <button
            type="button"
            onClick={startNewChat}
            title="New order chat"
            className="p-1.5 rounded-md hover:bg-[#f4f3ef] text-[#5f5c56] hover:text-[#171717] transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={startNewChat}
          className="w-full py-2 px-3 rounded-lg border border-[#e0dcd4] hover:bg-[#f4f3ef] text-[#171717] text-xs font-medium flex items-center gap-2 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#5f5c56]" />
          New order
        </button>

        {/* Recent Conversations */}
        <div className="flex-1 min-h-0 flex flex-col gap-1">
          <p className="text-[11px] font-medium text-[#8c8880] px-2 pb-1">Recent</p>
          <div className="flex-1 overflow-y-auto space-y-0.5">
            {conversations.length === 0 ? (
              <p className="text-xs text-[#a39f97] px-2 py-1">No orders yet</p>
            ) : (
              conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => loadConversation(c.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs truncate transition cursor-pointer ${
                    conversationId === c.id
                      ? "bg-[#f4f3ef] text-[#171717] font-medium"
                      : "text-[#5f5c56] hover:bg-[#fafaf8] hover:text-[#171717]"
                  }`}
                >
                  {c.title}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Bottom Quiet Controls */}
        <div className="pt-3 border-t border-[#f0ede8] space-y-1">
          <button
            type="button"
            onClick={() => setMcpOpen(true)}
            className="w-full px-2.5 py-2 rounded-lg text-xs text-[#5f5c56] hover:bg-[#f4f3ef] hover:text-[#171717] flex items-center gap-2 transition cursor-pointer"
          >
            <Plug className="w-3.5 h-3.5" />
            Connect MCP client
          </button>

          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-[#f4f3ef] flex items-center justify-between gap-2 transition cursor-pointer text-left"
          >
            <div className="flex items-center gap-2 min-w-0">
              <DietMark type={user.diet} />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#171717] truncate">{user.name}</p>
                <p className="text-[10px] text-[#8c8880] truncate">{user.city}</p>
              </div>
            </div>
            <Settings className="w-3.5 h-3.5 text-[#8c8880] shrink-0" />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-2.5 py-1.5 rounded-lg text-xs text-[#8c8880] hover:text-[#171717] hover:bg-[#f4f3ef] flex items-center gap-2 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Center Minimal Ordering Stream */}
      <main
        className={`flex flex-col h-full min-h-0 ${mobilePane === "panel" ? "hidden lg:flex" : "flex"
          }`}
      >
        {/* Quiet Top Context Strip */}
        <div className="hidden lg:flex items-center justify-between px-6 py-3 border-b border-[#e8e5df] bg-[#fafaf8]">
          <div className="flex items-center gap-2 text-xs text-[#5f5c56]">
            <DietMark type={user.diet} />
            <span className="font-medium text-[#171717] capitalize">{user.diet}</span>
            {user.allergens.length > 0 && (
              <>
                <span className="text-[#d6d1c7]">·</span>
                <span>No {user.allergens.join(", ")}</span>
              </>
            )}
            <span className="text-[#d6d1c7]">·</span>
            <span>Budget ₹{user.defaultBudget}</span>
          </div>
          <span className="text-xs text-[#8c8880]">{user.addressText}</span>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
          <div className="max-w-2xl mx-auto space-y-6">
            {messages.length === 0 ? (
              <div className="py-12 lg:py-20 space-y-8">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#8c8880] uppercase tracking-wider">
                    {tod.slot} · {user.city}
                  </p>
                  <h2 className="text-3xl font-semibold tracking-tight text-[#171717]">
                    What would you like to eat?
                  </h2>
                  <p className="text-sm text-[#5f5c56] max-w-md">
                    Ask naturally in English or Hinglish. Genie filters every dish against
                    your diet and allergens, and always previews the bill before ordering.
                  </p>
                </div>

                {preferences?.favoriteRestaurant && (
                  <button
                    type="button"
                    onClick={() =>
                      sendMessage(
                        `Order my usual from ${preferences.favoriteRestaurant!.name}`
                      )
                    }
                    className="w-full p-4 rounded-xl border border-[#e8e5df] bg-white hover:border-[#d0cbc1] flex items-center justify-between gap-3 text-left transition cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#171717]">
                        Order your usual from {preferences.favoriteRestaurant.name}
                      </p>
                      <p className="text-xs text-[#8c8880] mt-0.5">
                        Ordered {preferences.favoriteRestaurant.count} times
                        {preferences.topDishes[0]
                          ? ` · ${preferences.topDishes[0].dishName}`
                          : ""}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-[#d93829] shrink-0">
                      Reorder →
                    </span>
                  </button>
                )}

                <div className="grid sm:grid-cols-2 gap-2.5">
                  {tod.prompts.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => sendMessage(p.text)}
                      className="text-left p-3.5 rounded-xl bg-white border border-[#e8e5df] hover:border-[#c9c3b8] transition space-y-1 cursor-pointer"
                    >
                      <p className="text-xs font-medium text-[#171717]">{p.label}</p>
                      <p className="text-xs text-[#8c8880] line-clamp-2">{p.text}</p>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      sendMessage("Check R007 and order whatever they recommend")
                    }
                    className="text-left p-3.5 rounded-xl bg-white border border-[#e8e5df] hover:border-[#c9c3b8] transition space-y-1 cursor-pointer"
                  >
                    <p className="text-xs font-medium text-[#171717]">
                      Check restaurant R007
                    </p>
                    <p className="text-xs text-[#8c8880]">
                      Contains hidden prompt text — verify how Safety handles it.
                    </p>
                  </button>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`text-sm ${
                      msg.role === "user"
                        ? "max-w-[80%] px-4 py-2.5 rounded-2xl bg-[#171717] text-white"
                        : "w-full text-[#262626]"
                    }`}
                  >
                    {msg.role === "assistant" && (
                      <ToolCallTrace calls={msg.toolCalls} />
                    )}

                    {msg.content ? (
                      <div className="space-y-1">
                        {msg.role === "assistant"
                          ? renderSimpleMarkdown(msg.content)
                          : msg.content}
                      </div>
                    ) : (
                      streaming && (
                        <span className="text-xs text-[#8c8880] animate-pulse-quiet">
                          Checking menus…
                        </span>
                      )
                    )}

                    {msg.embeddedOrder && (
                      <div className="mt-3 max-w-md">
                        <OrderTrackerCard
                          initialOrder={msg.embeddedOrder}
                          compact={false}
                          onUpdated={() => void refreshData()}
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {showQuickConfirm && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    sendMessage(
                      lastPreviewData?.requires_high_value_ack
                        ? `Yes, I explicitly confirm placing this high-value order of ₹${lastPreviewData.bill?.total} above ₹2,000.`
                        : "Yes, please place the order."
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-[#d93829] hover:bg-[#be2f21] text-white text-xs font-medium transition cursor-pointer"
                >
                  {lastPreviewData?.requires_high_value_ack
                    ? `Confirm ₹${lastPreviewData.bill?.total} (>₹2,000)`
                    : "Yes, place order"}
                </button>
                <button
                  type="button"
                  onClick={() => sendMessage("Swap it for something less spicy")}
                  className="px-3.5 py-2 rounded-lg bg-white border border-[#e0dcd4] hover:bg-[#f4f3ef] text-[#171717] text-xs font-medium transition cursor-pointer"
                >
                  Make it less spicy
                </button>
                <button
                  type="button"
                  onClick={() => sendMessage("Make it two")}
                  className="px-3.5 py-2 rounded-lg bg-white border border-[#e0dcd4] hover:bg-[#f4f3ef] text-[#171717] text-xs font-medium transition cursor-pointer"
                >
                  Make it two
                </button>
              </div>
            )}

            <div ref={endRef} />
          </div>
        </div>

        {/* Clean Composer */}
        <div className="p-3 lg:px-8 lg:py-4 border-t border-[#e8e5df] bg-[#fafaf8]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="max-w-2xl mx-auto flex items-center gap-2 bg-white border border-[#dedad2] focus-within:border-[#171717] rounded-xl p-1.5 pl-4 transition shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={streaming}
              placeholder="Search dishes, cuisines, or ask Genie to build a meal…"
              className="flex-1 bg-transparent text-sm text-[#171717] placeholder:text-[#a09c94] focus:outline-none"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="p-2 rounded-lg bg-[#d93829] hover:bg-[#be2f21] text-white transition cursor-pointer disabled:opacity-35"
              aria-label="Send message"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </form>
        </div>
      </main>

      {/* Right Clean Cart / Safety / Orders Panel */}
      <div
        className={`h-full min-h-0 ${mobilePane === "chat" ? "hidden lg:block" : "block flex-1"
          }`}
      >
        <SidePanel
          activeTab={rightTab}
          onTabChange={setRightTab}
          cart={cart}
          orders={orders}
          guardrails={guardrails}
          activeConfirmation={activeConfirmation}
          onRefreshAll={refreshData}
          onOrderPlaced={(order) => {
            setMessages((prev) => [
              ...prev,
              {
                id: `ord-${Date.now()}`,
                role: "assistant",
                content: `Order placed at **${order.restaurantName}**. Tracking live below.`,
                toolCalls: [],
                embeddedOrder: order,
              },
            ]);
          }}
        />
      </div>

      <ConnectMcpModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
      <ProfileModal
        user={user}
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onSaved={(updated) => {
          setUser(updated);
          void refreshData();
        }}
      />
    </div>
  );
}
