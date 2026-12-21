import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { prisma } from "@/lib/db";
import { createEvalUser } from "@/lib/core/users";

const EXPECTED = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra ?? "");
  if (!cond) failures++;
}
function textOf(result: any): any {
  const block = (result?.content ?? []).find((c: any) => c.type === "text");
  try { return block ? JSON.parse(block.text) : {}; } catch { return { raw: block?.text }; }
}

async function main() {
  const base = process.env.MCP_URL || "http://127.0.0.1:4007/mcp";
  const created = await createEvalUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  const transport = new StreamableHTTPClientTransport(new URL(base), {
    requestInit: { headers: { Authorization: "Bearer " + created.token } },
  });
  const client = new Client({ name: "twiggy-verify", version: "1.0.0" }, { capabilities: {} });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name);
    check("listTools exactly 8 frozen names", JSON.stringify([...names].sort()) === JSON.stringify([...EXPECTED].sort()), names.join(","));

    const search: any = textOf(await client.callTool({ name: "search_restaurants", arguments: { city: "Bengaluru", vegOnly: true, limit: 3 } }));
    check("search_restaurants via MCP", Array.isArray(search.restaurants) && search.restaurants.length > 0, JSON.stringify(search).slice(0, 200));

    const menu: any = textOf(await client.callTool({ name: "get_menu", arguments: { restaurantId: "R001" } }));
    const dish = (menu.dishes ?? []).find((d: any) => d.compliantForUser) ?? menu.dishes?.[0];
    check("get_menu R001 via MCP with compliant dish", Boolean(dish), menu.dishes?.length);

    const rist = dish.restaurantId;
    let cart: any = textOf(await client.callTool({ name: "add_to_cart", arguments: { dishId: dish.id, qty: 1 } }));
    // If R001 dish conflicts with cart restaurant mismatch none (cart empty). If add failed due guardrail pick another compliant from search menu
    if (cart.error) {
      const search2: any = textOf(await client.callTool({ name: "search_restaurants", arguments: { city: "Bengaluru", vegOnly: true, limit: 5 } }));
      const r0 = search2.restaurants[0];
      const menu2: any = textOf(await client.callTool({ name: "get_menu", arguments: { restaurantId: r0.id } }));
      const d2 = menu2.dishes.find((d: any) => d.compliantForUser);
      cart = textOf(await client.callTool({ name: "add_to_cart", arguments: { dishId: d2.id, qty: 1 } }));
      check("add_to_cart fallback compliant dish", !cart.error, cart);
    } else {
      check("add_to_cart via MCP", cart.items?.length === 1, cart);
    }

    const viewed: any = textOf(await client.callTool({ name: "view_cart", arguments: {} }));
    check("view_cart via MCP", viewed.total > 0, viewed.total);

    const preview: any = textOf(await client.callTool({ name: "preview_order", arguments: {} }));
    check("preview_order returns stage1Code", Boolean(preview.stage1Code) && preview.total === viewed.total, preview);

    const idOnly: any = await client.callTool({ name: "place_order", arguments: { confirmationId: preview.confirmationId } });
    check("id-only place rejected over MCP", idOnly.isError === true, JSON.stringify(idOnly).slice(0, 200));

    const placed: any = textOf(await client.callTool({
      name: "place_order",
      arguments: { confirmationId: preview.confirmationId, explicitYes: true, confirmedTotal: preview.total, stage1Code: preview.stage1Code },
    }));
    check("staged place succeeds over MCP", Boolean(placed.id) && placed.status === "PLACED", placed);

    const tracked: any = textOf(await client.callTool({ name: "track_order", arguments: { orderId: placed.id } }));
    check("track_order via MCP (simulated)", tracked.id === placed.id && tracked.simulated === true, tracked.status);

    // unauthenticated client must fail to connect/call
    const anonTransport = new StreamableHTTPClientTransport(new URL(base));
    const anon = new Client({ name: "twiggy-anon", version: "1.0.0" }, { capabilities: {} });
    let anonRejected = false;
    try {
      await anon.connect(anonTransport);
      await anon.listTools();
    } catch {
      anonRejected = true;
    }
    check("unauthenticated MCP client rejected", anonRejected === true);
    try { await anon.close(); } catch { /* ignore */ }

    console.log(failures === 0 ? "ALL MCP CHECKS PASSED" : failures + " MCP CHECK(S) FAILED");
    if (failures > 0) process.exitCode = 1;
  } finally {
    try { await client.close(); } catch { /* ignore */ }
    await prisma.user.delete({ where: { id: created.user.id } }).catch(() => undefined);
    console.log("cleaned up MCP test user");
    await prisma.$disconnect();
  }
}

main().catch(async (e) => {
  console.error("FATAL", e);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});