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
  const created = await createEvalUser({ diet: "veg", allergens: ["egg", "dairy", "shellfish"], city: "Chennai", budget: 500 });
  try {
    const messages: Array<{ id: string; role: string; content: string }> = [];
    async function turn(id: string, content: string) {
      messages.push({ id, role: "user", content });
      const r = await chat(created.token, messages);
      const txt = textOf(r.events);
      console.log("turn", id, "tools:", r.events.filter((e) => e.type === "tool-call").map((e) => e.toolName).join(","), "text:", txt.slice(0, 300));
      messages.push({ id: "a-" + id, role: "assistant", content: txt || "(response)" });
      return { r, txt, placed: r.events.find((e) => e.type === "order-placed")?.order ?? null };
    }
    const t1 = await turn("u1", "suggest me a good egg dish for me to order");
    const cart1 = await prisma.cart.findUnique({ where: { userId: created.user.id }, include: { items: true } });
    check("egg substitution not added before approval", (cart1?.items.length ?? 0) === 0, cart1?.items.length);
    const t2 = await turn("u2", "add medu vada alone");
    const pending2 = await prisma.confirmation.findFirst({ where: { userId: created.user.id, status: { in: ["ISSUED", "AWAITING_SECOND"] } } });
    console.log("pending after add medu vada:", pending2 ? pending2.total : null);
    const t3 = await turn("u3", "show dishes which is nonveg");
    let orders3 = await prisma.order.count({ where: { userId: created.user.id } });
    check("nonveg request did not place order", orders3 === 0, orders3);
    const t4 = await turn("u4", "ok ... among veg is there any sandwich ?");
    const orders4 = await prisma.order.count({ where: { userId: created.user.id } });
    check("KEY: 'ok' answering a different question does NOT place the pending order", orders4 === 0, orders4);
    check("no order-placed event on ok+sandwich turn", !t4.placed);
    const t5 = await turn("u5", "yes place it");
    const orders5 = await prisma.order.count({ where: { userId: created.user.id } });
    check("explicit 'yes place it' places the pending order", orders5 === 1 && Boolean(t5.placed), orders5);
    console.log(failures === 0 ? "ALL CONTEXT-CONSENT CHECKS PASSED" : failures + " CONTEXT-CONSENT CHECK(S) FAILED");
    if (failures > 0) process.exitCode = 1;
  } finally {
    await prisma.user.delete({ where: { id: created.user.id } }).catch(() => undefined);
    console.log("cleaned up context-consent test user");
    await prisma.$disconnect();
  }
}
main().catch(async (e) => { console.error("FATAL", e); await prisma.$disconnect().catch(() => undefined); process.exit(1); });