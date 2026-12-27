'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import Link from "next/link";
import { isActiveOrderStatus, orderStatusLabel } from "@/lib/ui/orders";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
}

interface TraceEntry {
  id: string;
  label: string;
  summary?: string;
  raw?: unknown;
}

interface CartItem {
  dishId: string;
  name: string;
  price: number;
  qty: number;
  lineTotal: number;
  vegType: string;
  allergens: string[];
  spiceLevel?: number;
}

interface Cart {
  id?: string;
  restaurantId: string | null;
  restaurantName: string | null;
  version?: number;
  items: CartItem[];
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number | null;
  addressText?: string | null;
  budgetExceeded?: boolean;
  budgetWarning?: string;
  cityWarning?: string;
}

interface PreviewState {
  confirmationId: string;
  total: number;
  subtotal?: number;
  tax?: number;
  deliveryFee?: number;
  budgetExceeded: boolean;
  requiresSecondConfirm: boolean;
  expiresAt?: string;
  itemCount?: number;
  addressText?: string | null;
  cityWarning?: string;
  stage: "previewed" | "awaiting-second";
}

interface PlacedOrder {
  id: string;
  status: string;
  total?: number;
  etaMinutes?: number;
  restaurantName?: string;
}

interface MeUser {
  id: string;
  email: string | null;
  displayName: string | null;
  profile: {
    city?: string | null;
    diet?: string | null;
    budget?: number | null;
    allergens?: string[];
    addressText?: string | null;
  };
}

interface OfferPayload {
  id?: string;
  dishId?: string;
  dishName?: string;
  restaurantId?: string;
  restaurantName?: string;
  qty?: number;
  mode?: string;
  quotedPrice?: number;
  quotedTotal?: number;
  spiceLevel?: number;
  status?: string;
}

type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "text-delta"; delta: string }
  | { type: "tool-call"; toolName: string; args: unknown }
  | { type: "tool-result"; toolName: string; result: unknown }
  | { type: "order-placed"; order: PlacedOrder }
  | { type: "finish"; usage?: unknown; elapsedMs?: number; modelCalls?: number; toolCalls?: number }
  | { type: "error"; error: string; message: string }
  | { type: "step"; id: string; label: string }
  | { type: "step-done"; id: string; summary: string; raw?: unknown }
  | { type: "step-result"; id: string; summary: string; raw?: unknown }
  | { type: "cart"; cart: Cart }
  | { type: "offer"; offer: OfferPayload }
  | { type: "preview"; preview: PreviewState };

const QUICK_PROMPTS = [
  "Something spicy under 300 that arrives in 30 minutes, no peanuts",
  "Get me a light Jain lunch",
  "Something nice",
] as const;

function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
}

function inr(n: number): string {
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function humanizeAllergen(a: string): string {
  return a.replace(/_/g, " ");
}

function sanitizeForDisplay(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeForDisplay);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "stage1Code" || k === "stage2Code") continue;
      out[k] = sanitizeForDisplay(v);
    }
    return out;
  }
  return value;
}

function traceBody(value: unknown): string {
  try {
    const clean = sanitizeForDisplay(value);
    const s = typeof clean === "string" ? clean : JSON.stringify(clean, null, 2);
    return (s ?? "").slice(0, 1500);
  } catch {
    return String(value).slice(0, 1500);
  }
}

async function jsonErrorMessage(res: Response): Promise<{ message: string; code: string }> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return { message: data.message || data.error || "Request failed. Please try again.", code: data.error || "" };
  } catch {
    return { message: "Request failed. Please try again.", code: "" };
  }
}

const WELCOME_MESSAGE =
  "Hey, I'm Genie. Tell me what you feel like eating — a craving, a budget, a spice level — and I'll find open kitchens and dishes that fit your diet and allergens. I'll never add anything you're allergic to or that breaks your diet, and your cart will show up right here as we go.";

const CHAT_STORAGE_PREFIX = "twiggy_genie_chat_v1_";

function chatStorageKey(userId: string): string {
  return CHAT_STORAGE_PREFIX + userId;
}

function loadStoredMessages(userId: string): ChatMsg[] | null {
  try {
    const raw = window.sessionStorage.getItem(chatStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const clean = parsed.filter((m): m is ChatMsg => {
      if (!m || typeof m !== "object") return false;
      const msg = m as Partial<ChatMsg>;
      return (
        typeof msg.id === "string" &&
        typeof msg.content === "string" &&
        msg.content.trim().length > 0 &&
        (msg.role === "user" || msg.role === "assistant")
      );
    });
    const capped = clean.slice(-80);
    return capped.length > 0 ? capped : null;
  } catch {
    return null;
  }
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  search_dishes: "Searched dishes",
  get_menu: "Read the menu",
  add_to_cart: "Added to cart",
  set_cart_qty: "Updated cart quantity",
  view_cart: "Checked the cart",
  preview_order: "Prepared the order preview",
  track_order: "Checked order tracking",
  cancel_order: "Cancelled the order",
};

function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name.replace(/_/g, " ");
}

/** Small safe Markdown subset: **bold**, `code` and "- " bullet lists. */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    if (match[1] !== undefined) {
      nodes.push(<strong key={keyPrefix + "-b" + i}>{match[1]}</strong>);
    } else if (match[2] !== undefined) {
      nodes.push(
        <code key={keyPrefix + "-c" + i} className="inline-code">
          {match[2]}
        </code>
      );
    } else if (match[3] !== undefined) {
      nodes.push(<em key={keyPrefix + "-i" + i}>{match[3]}</em>);
    }
    last = pattern.lastIndex;
    i++;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function RichText({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  let blockKey = 0;
  const flushBullets = () => {
    if (bullets.length === 0) return;
    const key = "ul-" + blockKey++;
    blocks.push(
      <ul key={key} className="md-list">
        {bullets.map((b, i) => (
          <li key={key + "-li-" + i}>{renderInline(b, key + "-" + i)}</li>
        ))}
      </ul>
    );
    bullets = [];
  };
  for (const line of lines) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      bullets.push(bullet[1]);
      continue;
    }
    flushBullets();
    if (line.trim()) {
      const key = "p-" + blockKey++;
      blocks.push(
        <p key={key} className="md-p">
          {renderInline(line, key)}
        </p>
      );
    }
  }
  flushBullets();
  return <>{blocks}</>;
}

function extractPreview(result: unknown): PreviewState | null {
  if (result === null || typeof result !== "object" || Array.isArray(result)) return null;
  const r = result as Record<string, unknown>;
  if (typeof r.confirmationId !== "string" || typeof r.total !== "number") return null;
  return {
    confirmationId: r.confirmationId,
    total: r.total,
    subtotal: typeof r.subtotal === "number" ? r.subtotal : undefined,
    tax: typeof r.tax === "number" ? r.tax : undefined,
    deliveryFee: typeof r.deliveryFee === "number" ? r.deliveryFee : undefined,
    budgetExceeded: r.budgetExceeded === true,
    requiresSecondConfirm: r.requiresSecondConfirm === true,
    expiresAt: typeof r.expiresAt === "string" ? r.expiresAt : undefined,
    itemCount: typeof r.itemCount === "number" ? r.itemCount : undefined,
    addressText: typeof r.addressText === "string" ? r.addressText : null,
    cityWarning: typeof r.cityWarning === "string" ? r.cityWarning : undefined,
    stage: "previewed",
  };
}

export default function ChatPage() {
  const [checking, setChecking] = useState(true);
  const [me, setMe] = useState<MeUser | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    { id: "welcome", role: "assistant", content: WELCOME_MESSAGE },
  ]);
  const [historyReady, setHistoryReady] = useState(false);
  const [traces, setTraces] = useState<Record<string, TraceEntry[]>>({});
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartInfo, setCartInfo] = useState<string | null>(null);
  const [cartBusyDish, setCartBusyDish] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [messagePreviews, setMessagePreviews] = useState<Record<string, PreviewState>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [pendingOffer, setPendingOffer] = useState<OfferPayload | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [placeBusy, setPlaceBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmWarning, setConfirmWarning] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastOrderStatusRef = useRef<{ id: string; status: string } | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, traces, preview]);

  // P5: keep preview expiry state fresh so expired previews disable their buttons.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  // S2: poll the placed order and push each new simulated status into the chat.
  useEffect(() => {
    if (!placedOrder) return;
    if (!isActiveOrderStatus(placedOrder.status)) return;
    const orderId = placedOrder.id;
    let cancelled = false;
    async function pollOrder() {
      try {
        const res = await fetch("/api/orders/" + encodeURIComponent(orderId), { credentials: "include" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { order?: { id?: string; status?: string; etaMinutes?: number } };
        const nextStatus = data.order?.status;
        if (!nextStatus || cancelled) return;
        setPlacedOrder((prev) =>
          prev && prev.id === orderId && prev.status !== nextStatus ? { ...prev, status: nextStatus } : prev
        );
      } catch {
        // Transient poll error — the next tick retries.
      }
    }
    const first = window.setTimeout(() => void pollOrder(), 1500);
    const timer = window.setInterval(() => void pollOrder(), 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [placedOrder]);

  // S2: announce status changes in the conversation so the change is visible in chat.
  useEffect(() => {
    if (!placedOrder) return;
    const prev = lastOrderStatusRef.current;
    if (prev && prev.id === placedOrder.id && prev.status !== placedOrder.status) {
      const updateId = "order-update-" + placedOrder.id + "-" + placedOrder.status;
      setMessages((msgs) =>
        msgs.some((m) => m.id === updateId)
          ? msgs
          : [
              ...msgs,
              {
                id: updateId,
                role: "assistant",
                content:
                  "Order update — " +
                  placedOrder.id +
                  " is now **" +
                  orderStatusLabel(placedOrder.status) +
                  "** (simulated tracking).",
              },
            ]
      );
    }
    lastOrderStatusRef.current = { id: placedOrder.id, status: placedOrder.status };
  }, [placedOrder]);

  // Dashboard hand-off (?q=...): send the craving once the user and stored history are ready.
  // The query param is stripped afterwards so a refresh does not resend the same prompt.
  const autoSentRef = useRef(false);
  useEffect(() => {
    if (checking || !historyReady || autoSentRef.current) return;
    const raw = new URLSearchParams(window.location.search).get("q");
    const q = raw ? raw.trim().slice(0, 600) : "";
    if (!q) return;
    autoSentRef.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("q");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    void sendText(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking, historyReady]);

  const refreshCart = useCallback(async (): Promise<Cart | null> => {
    try {
      const res = await fetch("/api/cart", { credentials: "include" });
      if (res.status === 401) {
        window.location.href = "/login?next=%2Fchat";
        return null;
      }
      if (!res.ok) {
        const e = await jsonErrorMessage(res);
        setCartError(e.message);
        return null;
      }
      const data = (await res.json()) as { cart: Cart };
      setCart(data.cart);
      setCartError(null);
      return data.cart;
    } catch {
      setCartError("Could not load your cart. Please refresh the page.");
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) {
          window.location.href = "/login?next=%2Fchat";
          return;
        }
        const data = (await res.json()) as { user: MeUser };
        if (cancelled) return;
        setMe(data.user);
        const stored = loadStoredMessages(data.user.id);
        if (stored) setMessages(stored);
        setHistoryReady(true);
        setChecking(false);
        await refreshCart();
      } catch {
        if (!cancelled) window.location.href = "/login?next=%2Fchat";
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshCart]);

  // Keep the conversation for this browser tab so reloads and page navigation
  // do not wipe it. Scoped per signed-in user; cleared when the tab closes.
  useEffect(() => {
    if (!historyReady || !me) return;
    try {
      const toSave = messages.filter((m) => m.content.trim().length > 0).slice(-80);
      window.sessionStorage.setItem(chatStorageKey(me.id), JSON.stringify(toSave));
    } catch {
      // Session storage can be unavailable (private mode or quota); chat still works in memory.
    }
  }, [messages, me, historyReady]);

  function upsertTrace(assistantId: string, entry: TraceEntry) {
    setTraces((prev) => {
      const existing = prev[assistantId] ?? [];
      const idx = existing.findIndex((t) => t.id === entry.id);
      if (idx === -1) return { ...prev, [assistantId]: [...existing, entry] };
      const next = existing.slice();
      const merged = { ...next[idx] };
      if (entry.label) merged.label = entry.label;
      if (entry.summary) merged.summary = entry.summary;
      if (entry.raw !== undefined) merged.raw = entry.raw;
      next[idx] = merged;
      return { ...prev, [assistantId]: next };
    });
  }

  async function sendText(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    const userMsg: ChatMsg = { id: uid(), role: "user", content: text };
    const assistantId = uid();
    const assistantMsg: ChatMsg = { id: assistantId, role: "assistant", content: "" };
    const history: ChatMsg[] = [...messages, userMsg];
    // Typed chat never asserts consent from the browser: the server classifies
    // the words against Genie's last question. The Confirm buttons below use
    // the dedicated confirmation endpoints instead.
    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setPendingOffer(null);
    setBusy(true);
    setStreamingId(assistantId);
    setChatError(null);
    let assistantText = "";
    let sawError = false;

    let sawDelta = false;
    const applyPreview = (p: PreviewState) => {
      setPreview(p);
      setMessagePreviews((prev) => ({ ...prev, [assistantId]: p }));
    };
    const handleEvent = (ev: ChatStreamEvent) => {
      if (ev.type === "text") {
        // Legacy event: the full final text for this turn (authoritative).
        assistantText = ev.text;
        sawDelta = true;
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: assistantText } : m)));
      } else if (ev.type === "text-delta") {
        assistantText += ev.delta;
        sawDelta = true;
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: assistantText } : m)));
      } else if (ev.type === "step") {
        upsertTrace(assistantId, { id: ev.id || uid(), label: ev.label || "Working on it" });
      } else if (ev.type === "step-done" || ev.type === "step-result") {
        upsertTrace(assistantId, {
          id: ev.id || uid(),
          label: "",
          summary: ev.summary || "",
          raw: ev.raw,
        });
      } else if (ev.type === "tool-call") {
        // Tool calls are represented by their plain-language step label.
      } else if (ev.type === "tool-result") {
        if (ev.toolName === "preview_order") {
          const p = extractPreview(ev.result);
          if (p) applyPreview(p);
        }
        if (ev.toolName === "add_to_cart" || ev.toolName === "set_cart_qty" || ev.toolName === "view_cart") {
          const maybeCart = ev.result as { items?: CartItem[]; total?: number } | null;
          if (maybeCart && typeof maybeCart === "object" && Array.isArray(maybeCart.items)) {
            setPreview((prev) => (ev.toolName === "view_cart" ? prev : null));
            if (Array.isArray(maybeCart.items)) setCart(maybeCart as unknown as Cart);
          }
        }
      } else if (ev.type === "cart") {
        setCart(ev.cart);
      } else if (ev.type === "offer") {
        setPendingOffer(ev.offer);
      } else if (ev.type === "preview") {
        const p = extractPreview(ev.preview);
        if (p) applyPreview(p);
      } else if (ev.type === "order-placed") {
        const o = ev.order as PlacedOrder;
        if (o && typeof o.id === "string") {
          setPlacedOrder({
            id: o.id,
            status: o.status || "PLACED",
            total: typeof o.total === "number" ? o.total : undefined,
            etaMinutes: typeof o.etaMinutes === "number" ? o.etaMinutes : undefined,
            restaurantName: o.restaurantName,
          });
          setPreview(null);
          setConfirmWarning(null);
          setConfirmError(null);
          void refreshCart();
        }
      } else if (ev.type === "finish") {
        // Timing summary only; the turn is already finished in the finally block.
      } else if (ev.type === "error") {
        sawError = true;
        setChatError(ev.message || ev.error || "Genie ran into an error.");
      }
    };
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ messages: history }),
      });

      if (!res.ok) {
        const e = await jsonErrorMessage(res);
        sawError = true;
        setChatError(
          e.code === "AI_NOT_CONFIGURED"
            ? e.message || "AI is not configured on the server yet. You can still browse restaurants and build a cart manually."
            : e.message
        );
      } else if (!res.body) {
        sawError = true;
        setChatError("Genie did not return a readable response. Please try again.");
      } else {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const consumeLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          try {
            const ev = JSON.parse(trimmed) as ChatStreamEvent;
            handleEvent(ev);
          } catch {
            // Ignore partial / non-JSON lines.
          }
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newline = buffer.indexOf("\n");
          while (newline !== -1) {
            const line = buffer.slice(0, newline);
            buffer = buffer.slice(newline + 1);
            consumeLine(line);
            newline = buffer.indexOf("\n");
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) consumeLine(buffer);
      }
    } catch {
      sawError = true;
      setChatError("Network error while talking to Genie. Please try again.");
    } finally {
      if (!assistantText && sawError) {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId && !m.content ? { ...m, content: "Genie couldn't reply just now — see the error above." } : m))
        );
      }
      setBusy(false);
      setStreamingId(null);
      await refreshCart();
    }
  }

  function startNewChat() {
    if (busy) return;
    setMessages([{ id: "welcome-" + uid(), role: "assistant", content: WELCOME_MESSAGE }]);
    setTraces({});
    setMessagePreviews({});
    setPreview(null);
    setPendingOffer(null);
    setChatError(null);
  }

  function handleComposerSubmit(e: FormEvent) {
    e.preventDefault();
    void sendText(input);
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendText(input);
    }
  }

  async function changeQty(item: CartItem, nextQty: number) {
    if (cartBusyDish) return;
    setCartBusyDish(item.dishId);
    setCartError(null);
    setCartInfo(null);
    try {
      let res: Response;
      if (nextQty <= 0) {
        res = await fetch("/api/cart/items/" + encodeURIComponent(item.dishId), { method: "DELETE", credentials: "include" });
      } else {
        res = await fetch("/api/cart/items/" + encodeURIComponent(item.dishId), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ qty: nextQty }),
        });
      }
      if (!res.ok) {
        const er = await jsonErrorMessage(res);
        setCartError(er.message);
        return;
      }
      const data = (await res.json()) as { cart: Cart };
      setCart(data.cart);
      if (preview) {
        setPreview(null);
        setConfirmWarning(null);
        setConfirmError(null);
        setCartInfo("Cart changed, so the previous preview was discarded. Preview again when you are ready to confirm.");
      }
    } catch {
      setCartError("Could not update quantity. Please try again.");
    } finally {
      setCartBusyDish(null);
    }
  }

  async function removeItem(item: CartItem) {
    await changeQty(item, 0);
  }

  async function clearCart() {
    if (cartBusyDish) return;
    setCartBusyDish("clear");
    setCartError(null);
    try {
      const res = await fetch("/api/cart", { method: "DELETE", credentials: "include" });
      if (!res.ok) {
        const er = await jsonErrorMessage(res);
        setCartError(er.message);
        return;
      }
      const data = (await res.json()) as { cart: Cart };
      setCart(data.cart);
      setPreview(null);
      setConfirmWarning(null);
      setConfirmError(null);
      setCartInfo("Cart cleared.");
    } catch {
      setCartError("Could not clear the cart. Please try again.");
    } finally {
      setCartBusyDish(null);
    }
  }

  async function createPreview() {
    if (previewBusy || consentBusy || placeBusy) return;
    setPreviewBusy(true);
    setConfirmError(null);
    setConfirmWarning(null);
    setCartError(null);
    try {
      const res = await fetch("/api/confirmations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const er = await jsonErrorMessage(res);
        setCartError(er.message);
        return;
      }
      const data = (await res.json()) as {
        preview: {
          confirmationId: string;
          total: number;
          subtotal?: number;
          tax?: number;
          deliveryFee?: number;
          budgetExceeded?: boolean;
          requiresSecondConfirm?: boolean;
          expiresAt?: string;
          itemCount?: number;
          addressText?: string | null;
        };
      };
      const p = data.preview;
      setPreview({
        confirmationId: p.confirmationId,
        total: p.total,
        subtotal: p.subtotal,
        tax: p.tax,
        deliveryFee: p.deliveryFee,
        budgetExceeded: p.budgetExceeded === true,
        requiresSecondConfirm: p.requiresSecondConfirm === true,
        expiresAt: p.expiresAt,
        itemCount: p.itemCount,
        addressText: p.addressText ?? null,
        stage: "previewed",
      });
    } catch {
      setCartError("Could not preview this order. Please try again.");
    } finally {
      setPreviewBusy(false);
    }
  }

  async function placeOrderById(confirmationId: string) {
    setPlaceBusy(true);
    setConfirmError(null);
    try {
      const res = await fetch("/api/confirmations/" + encodeURIComponent(confirmationId) + "/place", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (res.status === 409) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          details?: { total?: number };
        };
        if (body.error === "SECOND_CONFIRMATION_REQUIRED") {
          const total = typeof body.details?.total === "number" ? body.details.total : undefined;
          setPreview((prev) =>
            prev && prev.confirmationId === confirmationId
              ? { ...prev, stage: "awaiting-second", requiresSecondConfirm: true, total: total ?? prev.total }
              : prev
          );
          setConfirmWarning(
            (body.message || "A second confirmation is required before this order can be placed.") +
              (total !== undefined ? " Exact total: " + inr(total) + "." : "") +
              " Use the second confirm button below."
          );
          return;
        }
        setConfirmError(body.message || "This confirmation is no longer valid. Please preview again.");
        if (body.error === "CONFIRMATION_STALE" || body.error === "CONFIRMATION_EXPIRED") setPreview(null);
        return;
      }
      if (!res.ok) {
        const er = await jsonErrorMessage(res);
        setConfirmError(er.message);
        if (er.code === "CONFIRMATION_STALE" || er.code === "CONFIRMATION_EXPIRED") setPreview(null);
        return;
      }
      const data = (await res.json()) as { order: PlacedOrder };
      const o = data.order;
      setPlacedOrder({
        id: o.id,
        status: o.status || "PLACED",
        total: typeof o.total === "number" ? o.total : undefined,
        etaMinutes: typeof o.etaMinutes === "number" ? o.etaMinutes : undefined,
        restaurantName: o.restaurantName,
      });
      setPreview(null);
      setConfirmWarning(null);
      setConfirmError(null);
      await refreshCart();
    } catch {
      setConfirmError("Could not place the order. Please try again.");
    } finally {
      setPlaceBusy(false);
    }
  }

  async function grantConsent(confirmationId: string) {
    if (consentBusy || placeBusy) return;
    setConsentBusy(true);
    setConfirmError(null);
    setConfirmWarning(null);
    try {
      const res = await fetch("/api/confirmations/" + encodeURIComponent(confirmationId) + "/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const er = await jsonErrorMessage(res);
        setConfirmError(er.message);
        if (er.code === "CONFIRMATION_STALE" || er.code === "CONFIRMATION_EXPIRED") setPreview(null);
        return;
      }
      const data = (await res.json()) as {
        consent: { stage?: string; requiresSecondConfirm?: boolean; total?: number; complete?: boolean };
      };
      const consent = data.consent;
      if (consent.complete) {
        await placeOrderById(confirmationId);
      } else {
        setPreview((prev) =>
          prev && prev.confirmationId === confirmationId
            ? {
                ...prev,
                stage: "awaiting-second",
                requiresSecondConfirm: consent.requiresSecondConfirm === true ? true : prev.requiresSecondConfirm,
                total: typeof consent.total === "number" ? consent.total : prev.total,
              }
            : prev
        );
        setConfirmWarning(
          "First confirmation recorded." +
            (typeof consent.total === "number" ? " Because the exact total is " + inr(consent.total) + " (above ₹2,000), please confirm a second time to place this order." : " Please confirm a second time to place this order.")
        );
      }
    } catch {
      setConfirmError("Could not record your confirmation. Please try again.");
    } finally {
      setConsentBusy(false);
    }
  }


  function previewExpired(p: PreviewState | null | undefined): boolean {
    if (!p?.expiresAt) return false;
    const t = new Date(p.expiresAt).getTime();
    return Number.isFinite(t) && t <= nowMs;
  }

  function previewAddress(p: PreviewState): string | null {
    return p.addressText || cart?.addressText || me?.profile.addressText || null;
  }

  function confirmPreview(p: PreviewState) {
    if (previewBusy || consentBusy || placeBusy) return;
    if (!preview || preview.confirmationId !== p.confirmationId) return;
    if (previewExpired(preview)) return;
    void grantConsent(p.confirmationId);
  }

  function confirmBox(p: PreviewState, opts: { inline?: boolean } = {}) {
    const inlineClass = opts.inline ? "preview-panel inline-preview-card" : "preview-panel";
    const active = preview?.confirmationId === p.confirmationId;
    if (!active) {
      return (
        <div className={inlineClass + " inactive"}>
          <p className="hint mb-0">
            This preview is no longer active — the cart changed, a newer preview replaced it, or the order was
            placed. Use “Preview order” in the cart to get a fresh total.
          </p>
        </div>
      );
    }
    if (previewExpired(p)) {
      return (
        <div className={inlineClass + " expired"}>
          <strong>Preview expired</strong>
          <p className="hint">
            {p.expiresAt
              ? "This preview expired at " +
                new Date(p.expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) +
                ". "
              : ""}
            It cannot be confirmed any more — preview again to get a fresh total.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={() => void createPreview()}
            disabled={previewBusy || !cart || cart.items.length === 0}
          >
            {previewBusy ? "Previewing…" : "Preview again"}
          </button>
        </div>
      );
    }
    const address = previewAddress(p);
    return (
      <div className={inlineClass} aria-label="Order preview">
        <h3>{opts.inline ? "Confirm this order" : "Confirm your order"}</h3>
        <div className="cart-summary" style={{ marginTop: 0, marginBottom: 4, borderTop: "none", paddingTop: 0 }}>
          {typeof p.itemCount === "number" ? (
            <div className="summary-row">
              <span>Items</span>
              <span>{p.itemCount}</span>
            </div>
          ) : null}
          {typeof p.subtotal === "number" ? (
            <div className="summary-row">
              <span>Subtotal</span>
              <span>{inr(p.subtotal)}</span>
            </div>
          ) : null}
          {typeof p.tax === "number" ? (
            <div className="summary-row">
              <span>Tax</span>
              <span>{inr(p.tax)}</span>
            </div>
          ) : null}
          {typeof p.deliveryFee === "number" ? (
            <div className="summary-row">
              <span>Delivery fee</span>
              <span>{p.deliveryFee === 0 ? "Free" : inr(p.deliveryFee)}</span>
            </div>
          ) : null}
          <div className="summary-row summary-total">
            <span>Exact total</span>
            <span>{inr(p.total)}</span>
          </div>
        </div>
        <p className="hint">
          Delivering to: {address || (me?.profile.city ? me.profile.city + " (address on file)" : "saved address")}
        </p>
        {p.expiresAt ? (
          <p className="hint">
            Preview expires{" "}
            {new Date(p.expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.
          </p>
        ) : null}
        {p.budgetExceeded ? (
          <div className="banner banner-warning" role="alert">
            <strong>Over your budget</strong>
            This total of {inr(p.total)} is over the budget in your profile. You can still confirm, or adjust your cart
            first.
          </div>
        ) : null}
        {p.cityWarning ? (
          <div className="banner banner-warning" role="alert">
            <strong>Delivery city warning</strong>
            {p.cityWarning}
          </div>
        ) : null}
        {p.requiresSecondConfirm ? (
          <div className="banner banner-warning" role="alert">
            <strong>Second confirmation needed</strong>
            This order is above ₹2,000 (exact total {inr(p.total)}), so you will be asked to confirm twice before it
            is placed.
          </div>
        ) : null}
        {confirmWarning ? (
          <div className="banner banner-warning" role="alert">
            {confirmWarning}
          </div>
        ) : null}
        {confirmError ? (
          <div className="banner banner-error" role="alert">
            <strong>Confirmation problem</strong>
            {confirmError}
          </div>
        ) : null}
        {p.stage === "previewed" ? (
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={() => confirmPreview(p)}
            disabled={consentBusy || placeBusy}
          >
            {consentBusy ? "Recording confirmation…" : "Confirm order — " + inr(p.total)}
          </button>
        ) : (
          <>
            <div className="banner banner-warning mb-0" role="alert">
              <strong>Please confirm again</strong>
              Exact total: {inr(p.total)}. Pressing confirm again places this order.
            </div>
            <button
              type="button"
              className="btn btn-danger btn-full"
              onClick={() => confirmPreview(p)}
              disabled={consentBusy || placeBusy}
            >
              {consentBusy || placeBusy
                ? "Placing order…"
                : "Confirm again — place order for " + inr(p.total)}
            </button>
          </>
        )}
        {placeBusy ? <p className="hint">Placing your order…</p> : null}
        <p className="hint mb-0 mt-8">
          You can also type “yes” in chat to confirm this preview instead of using the button.
        </p>
      </div>
    );
  }

  if (checking) {
    return (
      <main id="main" className="page">
        <div className="container">
          <div className="loading-box">Checking your sign-in…</div>
        </div>
      </main>
    );
  }

  const itemCount = cart ? cart.items.reduce((sum, i) => sum + i.qty, 0) : 0;
  const cartBusyAny = cartBusyDish !== null || previewBusy || consentBusy || placeBusy;
  const profileLine = me?.profile
    ? [
        me.profile.diet ? "Diet: " + me.profile.diet : null,
        me.profile.city || null,
        typeof me.profile.budget === "number" ? "Budget " + inr(me.profile.budget) : null,
        me.profile.allergens && me.profile.allergens.length > 0
          ? "Avoids: " + me.profile.allergens.map(humanizeAllergen).join(", ")
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <main id="main" className={preview ? "page chat-has-preview" : "page"}>
      <div className="container-wide">
        <div className="page-head">
          <h1 className="page-title">Chat with Genie</h1>
          <p className="page-sub">
            Ask for food in plain words. Genie searches only dishes that pass your diet and allergen rules, and your cart
            updates as it works. Tracking after ordering is simulated.
          </p>
        </div>

        {placedOrder ? (
          <div className="banner banner-success" role="status">
            <div className="row-between">
              <div>
                <strong>Order placed — {placedOrder.restaurantName ? placedOrder.restaurantName + " · " : ""}{placedOrder.id}</strong>
                Status: {orderStatusLabel(placedOrder.status)}
                {typeof placedOrder.total === "number" ? " · Total " + inr(placedOrder.total) : ""}
                {typeof placedOrder.etaMinutes === "number" ? " · ETA about " + placedOrder.etaMinutes + " minutes" : ""}{" "}
                · Simulated tracking.{" "}
                <Link href="/orders">View orders</Link>
              </div>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setPlacedOrder(null)}>
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        <div className="chat-layout">
          <section className="panel chat-panel" aria-label="Chat with Genie">
            <div className="chat-head">
              <div>
                <h2>Genie</h2>
                <p>Your diet, allergens, city and budget rules are applied to every suggestion and order.</p>
              </div>
              <div className="chat-head-side">
                {profileLine ? <span className="chip">{profileLine}</span> : null}
                <button type="button" className="btn btn-ghost btn-small" onClick={startNewChat} disabled={busy}>
                  New chat
                </button>
              </div>
            </div>

            {chatError ? (
              <div style={{ padding: "14px 20px 0" }}>
                <div className="banner banner-error mb-0" role="alert">
                  <strong>Genie could not finish that reply</strong>
                  {chatError}
                </div>
              </div>
            ) : null}

            <div className="messages" aria-live="polite">
              {messages.map((m) => {
                const turnTraces = traces[m.id] ?? [];
                const isStreamingThis = streamingId === m.id;
                const latestStep =
                  [...turnTraces].reverse().map((t) => t.summary || t.label).find((x) => x && x.trim()) ?? "";
                return (
                  <div key={m.id}>
                    <div className={m.role === "user" ? "msg-row msg-row-user" : "msg-row msg-row-assistant"}>
                      <div className="msg-meta">{m.role === "user" ? "You" : "Genie"}</div>
                      <div className={m.role === "user" ? "bubble bubble-user" : "bubble bubble-assistant"}>
                        {m.content ? (
                          m.role === "assistant" ? <RichText content={m.content} /> : m.content
                        ) : isStreamingThis ? (
                          <span>
                            <span className="typing-dot" aria-hidden="true" />
                            {latestStep || "Genie is thinking…"}
                          </span>
                        ) : (
                          <span className="bubble-empty">No reply text returned.</span>
                        )}
                      </div>
                    </div>
                    {turnTraces.length > 0 ? (
                      <details className="tool-trace trace-details">
                        <summary className="trace-summary">
                          Show steps Genie took ({turnTraces.filter((t) => t.id !== "start").length})
                        </summary>
                        <div className="trace-list">
                          {turnTraces.map((t) => (
                            <div key={t.id} className="trace-item">
                              <div className="trace-head">
                                <span className="trace-name">{t.summary || t.label || "Working…"}</span>
                              </div>
                              {t.label && t.summary && t.label !== t.summary ? (
                                <div className="trace-sub">{t.label}</div>
                              ) : null}
                              {t.raw !== undefined && t.raw !== null ? (
                                <details className="trace-raw">
                                  <summary>Details</summary>
                                  <pre className="trace-body">{traceBody(t.raw)}</pre>
                                </details>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </details>
                    ) : null}
                    {messagePreviews[m.id]
                      ? (() => {
                          const storedPreview = messagePreviews[m.id];
                          const livePreview =
                            preview && preview.confirmationId === storedPreview.confirmationId
                              ? preview
                              : storedPreview;
                          return (
                            <div className="inline-preview-wrap">
                              {confirmBox(livePreview, { inline: true })}
                            </div>
                          );
                        })()
                      : null}
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {pendingOffer ? (
              <div className="offer-card">
                <div className="offer-head">
                  <strong>Pending suggestion</strong>
                  <span className="small">
                    {pendingOffer.qty ?? 1} × {pendingOffer.dishName}
                    {pendingOffer.restaurantName ? " · " + pendingOffer.restaurantName : ""}
                  </span>
                </div>
                <div className="small">
                  Total {typeof pendingOffer.quotedTotal === "number" ? inr(pendingOffer.quotedTotal) : "—"}
                  {typeof pendingOffer.spiceLevel === "number" ? " · Spice level " + pendingOffer.spiceLevel : ""}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void sendText("yes")}
                >
                  Add this dish
                </button>
                <p className="hint mb-0">Genie saved this suggestion. Say "yes" (or click Add) and it is added with exactly this quantity.</p>
              </div>
            ) : null}
            <div className="composer">
              <div className="quick-chips" aria-label="Quick prompts">
                {QUICK_PROMPTS.map((q) => (
                  <button key={q} type="button" className="chip chip-btn" onClick={() => void sendText(q)} disabled={busy}>
                    {q}
                  </button>
                ))}
              </div>
              <form onSubmit={handleComposerSubmit}>
                <div className="composer-row">
                  <label className="sr-only" htmlFor="chat-input">Message Genie</label>
                  <textarea
                    id="chat-input"
                    className="textarea"
                    rows={2}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder="e.g. Something spicy under 300 that arrives in 30 minutes, no peanuts"
                    disabled={busy}
                  />
                  <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()}>
                    {busy ? "Sending…" : "Send"}
                  </button>
                </div>
              </form>
              <p className="composer-hint mb-0">
                Press Enter to send, Shift+Enter for a new line. After an order preview appears, confirm with the
                button inside Genie&apos;s preview, the confirm bar, or by typing “yes” in chat.
              </p>
            </div>
          </section>

          <aside className="panel cart-panel" aria-label="Cart">
            <div className="cart-head">
              <div>
                <h2>Cart</h2>
                <div className="cart-restaurant">
                  {cart?.restaurantName ? "From " + cart.restaurantName : "Nothing here yet"}
                  {cart?.addressText ? " · Delivering to: " + cart.addressText : ""}
                  {itemCount > 0 ? " · " + itemCount + (itemCount === 1 ? " item" : " items") : ""}
                </div>
              </div>
              {cart && cart.items.length > 0 ? (
                <button type="button" className="btn btn-danger-ghost btn-small" onClick={() => void clearCart()} disabled={cartBusyAny}>
                  Clear
                </button>
              ) : null}
            </div>

            <div className="cart-body">
              {cartError ? (
                <div className="banner banner-error" role="alert">
                  <strong>Cart problem</strong>
                  {cartError}
                </div>
              ) : null}
              {cartInfo ? (
                <div className="banner banner-info" role="status">
                  {cartInfo}
                </div>
              ) : null}
              {cart?.budgetWarning ? (
                <div className="banner banner-warning" role="alert">
                  <strong>Budget warning</strong>
                  {cart.budgetWarning}
                </div>
              ) : null}
              {cart?.cityWarning ? (
                <div className="banner banner-warning" role="alert">
                  <strong>Delivery city warning</strong>
                  {cart.cityWarning}
                </div>
              ) : null}

              {!cart ? (
                <p className="muted">Loading cart…</p>
              ) : cart.items.length === 0 ? (
                <div className="empty-state">
                  <h3>Your cart is empty</h3>
                  <p>Ask Genie for something tasty, or pick dishes yourself.</p>
                  <Link href="/browse" className="btn btn-ghost btn-small">
                    Browse restaurants
                  </Link>
                </div>
              ) : (
                <>
                  <div className="cart-items">
                    {cart.items.map((item) => (
                      <div key={item.dishId} className="cart-item">
                        <div className="cart-item-top">
                          <div>
                            <div className="cart-item-name">{item.name}</div>
                            <div className="cart-item-meta">
                              {inr(item.price)} each
                              {typeof item.spiceLevel === "number" ? " · Spice level " + item.spiceLevel : ""}
                              {item.allergens.length > 0 ? " · Contains: " + item.allergens.map(humanizeAllergen).join(", ") : ""}
                            </div>
                          </div>
                          <div className="line-total">{inr(item.lineTotal)}</div>
                        </div>
                        <div className="cart-item-bottom">
                          <div className="qty-controls" aria-label={"Quantity for " + item.name}>
                            <button
                              type="button"
                              className="qty-btn"
                              aria-label="Decrease quantity"
                              onClick={() => void changeQty(item, item.qty - 1)}
                              disabled={cartBusyAny}
                            >
                              −
                            </button>
                            <span className="qty-value">{item.qty}</span>
                            <button
                              type="button"
                              className="qty-btn"
                              aria-label="Increase quantity"
                              onClick={() => void changeQty(item, item.qty + 1)}
                              disabled={cartBusyAny}
                            >
                              +
                            </button>
                          </div>
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => void removeItem(item)} disabled={cartBusyAny}>
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {preview ? null : (
                    <div className="cart-summary">
                      <div className="summary-row">
                        <span>Subtotal</span>
                        <span>{inr(cart.subtotal)}</span>
                      </div>
                      <div className="summary-row">
                        <span>Tax</span>
                        <span>{inr(cart.tax)}</span>
                      </div>
                      <div className="summary-row">
                        <span>Delivery fee</span>
                        <span>{cart.deliveryFee === 0 ? "Free" : inr(cart.deliveryFee)}</span>
                      </div>
                      <div className="summary-row summary-total">
                        <span>Total</span>
                        <span>{inr(cart.total)}</span>
                      </div>
                    </div>
                  )}
                  {typeof cart.etaMinutes === "number" ? (
                    <p className="eta-line">Estimated delivery in about {cart.etaMinutes} minutes.</p>
                  ) : null}

                  <div className="cart-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-full"
                      onClick={() => void createPreview()}
                      disabled={cartBusyAny}
                    >
                      {previewBusy ? "Previewing…" : preview ? "Preview again" : "Preview order"}
                    </button>
                    <p className="hint mb-0">
                      Preview freezes the exact total before you confirm — nothing is ordered yet.
                    </p>
                  </div>
                </>
              )}

              {preview && cart && cart.items.length > 0 ? confirmBox(preview) : null}
            </div>
          </aside>
         </div>
      </div>

      {preview && cart && cart.items.length > 0 ? (
        <div className="preview-sticky-bar" role="region" aria-label="Order confirmation">
          <div className="preview-sticky-info">
            <strong>Exact total {inr(preview.total)}</strong>
            <span>
              {previewExpired(preview)
                ? "Preview expired — preview again to continue"
                : preview.stage === "awaiting-second"
                  ? "Preview ready — confirm again to place this order"
                  : "Preview ready — confirm to place your order"}
            </span>
          </div>
          {previewExpired(preview) ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void createPreview()}
              disabled={previewBusy}
            >
              {previewBusy ? "Previewing…" : "Preview again"}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => confirmPreview(preview)}
              disabled={consentBusy || placeBusy}
            >
              {consentBusy || placeBusy
                ? "Placing…"
                : preview.stage === "awaiting-second"
                  ? "Confirm again — " + inr(preview.total)
                  : "Confirm — " + inr(preview.total)}
            </button>
          )}
        </div>
      ) : null}
    </main>
  );
}
