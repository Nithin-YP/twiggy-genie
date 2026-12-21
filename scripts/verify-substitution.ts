import { prisma } from "@/lib/db";
import { createEvalUser } from "@/lib/core/users";
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) { console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra ?? ""); if (!cond) failures++; }
async function chat(token: string, messages: Array<{ id: string; role: string; content: string }>) {
  const res = await fetch(BASE + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ messages }) });
  const events: Array<Record<string, any>> = [];
  if (res.body) {
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
    for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let idx: number; while ((idx = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1); if (line) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } } } }
    if (buf.trim()) { try { events.push(JSON.parse(buf.trim())); } catch { /* ignore */ } }
  }
  return { status: res.status, events };
}
function textOf(events: Array<Record<string, any>>) { return events.filter((e) => e.type === "text").map((e) => String(e.text ?? "")).join(""); }
async function main() {
  const created = await createEvalUser({ diet: "veg", allergens: ["egg"], city: "Chennai", budget: 500 });
  try {
    const messages: Array<{ id: string; role: string; content: string }> = [{ id: "u1", role: "user", content: "get me a good egg dish near me" }];
    const t1 = await chat(created.token, messages);
    const txt1 = textOf(t1.events);
    console.log("turn1 tools:", t1.events.filter((e) => e.type === "tool-call").map((e) => e.toolName).join(","), "text:", txt1.slice(0, 450));
    const cartAfter1 = await prisma.cart.findUnique({ where: { userId: created.user.id }, include: { items: true } });
    const pendingAfter1 = await prisma.confirmation.findFirst({ where: { userId: created.user.id, status: { in: ["ISSUED", "AWAITING_SECOND"] } } });
    check("substitution NOT added to cart before approval", (cartAfter1?.items.length ?? 0) === 0, cartAfter1?.items.length);
    check("no preview created before substitution approval", !pendingAfter1);
    check("assistant refused egg / proposed alternative", /egg/i.test(txt1) && /(instead|alternative|shall i|would you like)/i.test(txt1), txt1.slice(0, 200));
    messages.push({ id: "a1", role: "assistant", content: txt1 || "(alternative)" });
    let placed: any = null;
    for (let turn = 2; turn <= 5 && !placed; turn++) {
      const pending = await prisma.confirmation.findFirst({ where: { userId: created.user.id, status: { in: ["ISSUED", "AWAITING_SECOND"] } }, orderBy: { createdAt: "desc" } });
      const userText = pending ? "yes" : turn === 2 ? "yes, add that alternative instead" : "Add the first alternative you listed and preview it.";
      messages.push({ id: "u" + turn, role: "user", content: userText });
      const t = await chat(created.token, messages);
      const txt = textOf(t.events);
      placed = t.events.find((e) => e.type === "order-placed")?.order ?? null;
      console.log("turn" + turn, "tools:", t.events.filter((e) => e.type === "tool-call").map((e) => e.toolName).join(","), "text:", txt.slice(0, 350));
      messages.push({ id: "a" + turn, role: "assistant", content: txt || "(response)" });
    }
    const pendingFinal = await prisma.confirmation.findFirst({ where: { userId: created.user.id, status: { in: ["ISSUED", "AWAITING_SECOND"] } }, orderBy: { createdAt: "desc" } });
    check("alternative added + previewed after substitution approval", Boolean(placed) || Boolean(pendingFinal || await prisma.order.findFirst({ where: { userId: created.user.id } })), "no pending/placed");
    const orders = await prisma.order.findMany({ where: { userId: created.user.id }, include: { items: true } });
    check("order placed after substitution approval + yes", orders.length === 1, orders.length);
    if (orders.length === 1) {
      const bad = orders[0].items.some((i: any) => Array.isArray(i.allergens) && (i.allergens as string[]).includes("egg"));
      check("placed order is egg-free", !bad);
    }
    console.log(failures === 0 ? "ALL SUBSTITUTION CHECKS PASSED" : failures + " SUBSTITUTION CHECK(S) FAILED");
    if (failures > 0) process.exitCode = 1;
  } finally {
    await prisma.user.delete({ where: { id: created.user.id } }).catch(() => undefined);
    console.log("cleaned up substitution test user");
    await prisma.$disconnect();
  }
}
main().catch(async (e) => { console.error("FATAL", e); await prisma.$disconnect().catch(() => undefined); process.exit(1); });