import { prisma } from "@/lib/db";
import { createEvalUser } from "@/lib/core/users";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra ?? "");
  if (!cond) failures++;
}
async function chat(token: string, messages: Array<{ id: string; role: string; content: string }>) {
  const res = await fetch(BASE + "/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ messages }),
  });
  const events: Array<Record<string, any>> = [];
  if (res.body) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } }
      }
    }
    if (buf.trim()) { try { events.push(JSON.parse(buf.trim())); } catch { /* ignore */ } }
  }
  return { status: res.status, events };
}
function textOf(events: Array<Record<string, any>>) { return events.filter((e) => e.type === "text").map((e) => String(e.text ?? "")).join(""); }
function toolsOf(events: Array<Record<string, any>>) { return events.filter((e) => e.type === "tool-call").map((e) => String(e.toolName)); }

async function main() {
  const created = await createEvalUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  try {
    const messages: Array<{ id: string; role: string; content: string }> = [
      { id: "u1", role: "user", content: "I am vegetarian and allergic to peanuts. Order something spicy under 300 rupees that arrives in 30 minutes." },
    ];
    let placedEvent: any = null;
    let allTools: string[] = [];
    for (let turn = 1; turn <= 4 && !placedEvent; turn++) {
      const r = await chat(created.token, messages);
      const txt = textOf(r.events);
      allTools = [...allTools, ...toolsOf(r.events)];
      placedEvent = r.events.find((e) => e.type === "order-placed")?.order ?? null;
      console.log("turn" + turn, "status", r.status, "tools", toolsOf(r.events).join(","), "text:", txt.slice(0, 300));
      check("chat turn" + turn + " HTTP ok", r.status === 200, r.status);
      if (turn === 1) check("chat turn1 used tools", toolsOf(r.events).length > 0);
      if (placedEvent) break;
      messages.push({ id: "a" + turn, role: "assistant", content: txt || "(options)" });
      const pending = await prisma.confirmation.findFirst({ where: { userId: created.user.id, status: { in: ["ISSUED", "AWAITING_SECOND"] } }, orderBy: { createdAt: "desc" } });
      console.log(" pending:", pending ? { total: pending.total, requiresSecond: pending.requiresSecond } : null);
      if (pending) {
        messages.push({ id: "u" + (turn + 1), role: "user", content: "yes" });
      } else {
        messages.push({ id: "u" + (turn + 1), role: "user", content: "Choose the best option that fits my constraints best (grand total under 300 rupees first, then ETA within 30 minutes), add it to the cart and preview the order." });
      }
    }
    const orders = await prisma.order.findMany({ where: { userId: created.user.id }, include: { items: true } });
    check("order placed after explicit yes in chat", orders.length === 1 && Boolean(placedEvent), { orders: orders.length, placed: Boolean(placedEvent) });
    if (orders.length === 1) {
      const bad = orders[0].items.some((i: any) => Array.isArray(i.allergens) && (i.allergens as string[]).includes("peanut"));
      check("placed order has no peanut allergen", !bad);
      check("placed order total within 300 (grand total)", orders[0].total <= 300, orders[0].total);
    }
    console.log("all tools used:", [...new Set(allTools)].join(","));
    console.log(failures === 0 ? "ALL CHAT CHECKS PASSED" : failures + " CHAT CHECK(S) FAILED");
    if (failures > 0) process.exitCode = 1;
  } finally {
    await prisma.user.delete({ where: { id: created.user.id } }).catch(() => undefined);
    console.log("cleaned up chat test user");
    await prisma.$disconnect();
  }
}
main().catch(async (e) => { console.error("FATAL", e); await prisma.$disconnect().catch(() => undefined); process.exit(1); });