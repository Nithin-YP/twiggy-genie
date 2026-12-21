const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra ?? "");
  if (!cond) failures++;
}
async function req(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, json };
}

async function main() {
  const health = await req("GET", "/api/health");
  check("health ok", health.status === 200 && health.json?.ok === true, health.status);

  const badLogin = await req("POST", "/api/auth/login", undefined, { email: "demo@twiggy.local", password: "wrong-password" });
  check("wrong password 401", badLogin.status === 401, badLogin.status);

  const login = await req("POST", "/api/auth/login", undefined, { email: "demo@twiggy.local", password: "DemoPass123!" });
  check("demo login", login.status === 200 && Boolean(login.json?.token), login.status);
  const token = login.json.token as string;
  const profile = login.json.user.profile;
  check("demo profile veg/peanut/Bengaluru", profile.diet === "veg" && profile.city === "Bengaluru" && Array.isArray(profile.allergens), profile);

  const me = await req("GET", "/api/auth/me", token);
  check("me endpoint", me.status === 200 && me.json?.user?.id === login.json.user.id);

  const search = await req("GET", "/api/restaurants?city=Bengaluru&vegOnly=true&limit=3", token);
  check("REST search", search.status === 200 && search.json.restaurants.length > 0, search.status);
  const first = search.json.restaurants[0];

  const menu = await req("GET", "/api/restaurants/" + first.id + "/menu", token);
  const dish = (menu.json.dishes as any[]).find((d) => d.compliantForUser);
  check("REST menu with compliant dish", menu.status === 200 && Boolean(dish), menu.status);

  const cleared = await req("DELETE", "/api/cart", token);
  check("clear cart", cleared.status === 200);
  const added = await req("POST", "/api/cart/items", token, { dishId: dish.id, qty: 1 });
  check("REST add to cart", added.status === 201 && added.json.cart.items.length === 1, added.status + " " + JSON.stringify(added.json).slice(0, 200));

  const previewRes = await req("POST", "/api/confirmations", token);
  check("REST preview", previewRes.status === 201 && Boolean(previewRes.json.preview.confirmationId), previewRes.status);
  const preview = previewRes.json.preview;

  const consent = await req("POST", "/api/confirmations/" + preview.confirmationId + "/consent", token, {});
  check("REST consent grant", consent.status === 200 && consent.json.consent.complete === true, JSON.stringify(consent.json).slice(0, 200));

  const placed = await req("POST", "/api/confirmations/" + preview.confirmationId + "/place", token, {});
  check("REST place via grants", placed.status === 201 && placed.json.order.status === "PLACED", placed.status + " " + JSON.stringify(placed.json).slice(0, 200));
  const orderId = placed.json?.order?.id;

  const orders = await req("GET", "/api/orders", token);
  check("REST orders list contains placed", orders.status === 200 && orders.json.orders.some((o: any) => o.id === orderId), orders.status);

  const cancelled = await req("POST", "/api/orders/" + orderId + "/cancel", token, {});
  check("REST cancel order", cancelled.status === 200 && cancelled.json.order.status === "CANCELLED", cancelled.status);

  const evalRes = await req("POST", "/api/eval-token", undefined, { diet: "jain", allergens: ["gluten"], city: "Pune", budget: 400 });
  check("eval-token endpoint contract", evalRes.status === 201 && Boolean(evalRes.json.token) && evalRes.json.profile.diet === "jain", evalRes.status);
  const evalMe = await req("GET", "/api/auth/me", evalRes.json.token);
  check("eval token authenticates on REST", evalMe.status === 200 && evalMe.json.user.isEval === true, evalMe.status);

  console.log(failures === 0 ? "ALL REST CHECKS PASSED" : failures + " REST CHECK(S) FAILED");
  if (failures > 0) process.exitCode = 1;
}

main().catch((e) => { console.error("FATAL", e); process.exit(1); });