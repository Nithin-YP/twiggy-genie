import { prisma } from "@/lib/db";
import { createEvalUser, createWebUser, loginWebUser, authenticateToken } from "@/lib/core/users";
import { searchCompliantDishes, searchRestaurants, getMenu } from "@/lib/core/catalog";
import { addToCart, getCartView, clearCart } from "@/lib/core/cart";
import { previewOrder, placeOrder, getOrder, cancelOrder } from "@/lib/core/confirmations";
import { AppError, SecondConfirmationRequiredError } from "@/lib/errors";

let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) {
    console.log("PASS", name);
  } else {
    failures++;
    console.log("FAIL", name, extra ?? "");
  }
}
async function expectCode(name: string, fn: () => Promise<unknown>, code: string) {
  try {
    await fn();
    check(name, false, "did not throw");
  } catch (e) {
    const got = e instanceof AppError ? e.code : String(e);
    check(name, got === code, "expected " + code + " got " + got);
    return e;
  }
  return null;
}

async function main() {
  const createdUserIds: string[] = [];
  try {
    // 1) Catalog sanity on real dataset
    const eval1 = await createEvalUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    createdUserIds.push(eval1.user.id);
    const authUser = await authenticateToken(eval1.token);
    check("eval token authenticates", authUser.id === eval1.user.id && authUser.isEval === true);

    const search = await searchRestaurants(eval1.user.profile, { city: "Bengaluru", vegOnly: true, maxEtaMins: 30, limit: 5 });
    check("search Bengaluru veg <=30min returns results", search.restaurants.length > 0, search.total);
    check("search results are open and meet ETA", search.restaurants.every((r) => r.isOpen && r.etaMinutes <= 30));

    const menu = await getMenu("R001", eval1.user.profile);
    check("get_menu R001 works with verbatim id", menu.restaurant.id === "R001" && menu.dishes.length === 25, menu.dishes.length);

    // Intent-1 style compliant pick: spicy, veg, peanut-free, ETA<=30
    const candidates = await searchCompliantDishes(eval1.user.profile, { query: "masala", city: "Bengaluru", maxEtaMins: 30, minSpice: 3, limit: 10 });
    const pick = candidates[0] ?? (await searchCompliantDishes(eval1.user.profile, { city: "Bengaluru", maxEtaMins: 30, limit: 10 }))[0];
    check("compliant dish candidate found", Boolean(pick), "none");

    // 2) Allergen hard block (real peanut dish from dataset)
    const allDishes = await prisma.dish.findMany({ take: 400 });
    const peanutDish = allDishes.find((d) => Array.isArray(d.allergens) && (d.allergens as string[]).includes("peanut"));
    if (peanutDish) {
      await expectCode("allergen add blocked", () => addToCart(eval1.user.id, eval1.user.profile, { dishId: peanutDish.id, qty: 1 }), "GUARDRAIL_VIOLATION");
    } else {
      check("allergen add blocked (fixture present)", false, "no peanut dish in first 400");
    }

    // 3) Cart -> preview -> staged place (<=2000)
    await clearCart(eval1.user.id, eval1.user.profile);
    const cart1 = await addToCart(eval1.user.id, eval1.user.profile, { dishId: pick.id, qty: 1 });
    check("cart add + single restaurant", cart1.items.length === 1 && cart1.restaurantId === pick.restaurantId);
    const preview = await previewOrder(eval1.user.id, eval1.user.profile);
    check("preview issued with stage1 code", Boolean(preview.stage1Code) && preview.total === cart1.total);
    await expectCode(
      "id-only place rejected (no silent bypass)",
      () => placeOrder(eval1.user.id, eval1.user.profile, preview.confirmationId, { kind: "codes", explicitYes: false, confirmedTotal: preview.total, actorType: "automated-client" }),
      "CONSENT_REQUIRED"
    );
    const order = await placeOrder(eval1.user.id, eval1.user.profile, preview.confirmationId, {
      kind: "codes", explicitYes: true, confirmedTotal: preview.total, stage1Code: preview.stage1Code, actorType: "automated-client",
    });
    check("staged place succeeds <=2000", order.status === "PLACED" && order.simulated === true, order.status);
    const tracked = await getOrder(eval1.user.id, order.id);
    check("track_order returns order", tracked.id === order.id);
    const replay = await placeOrder(eval1.user.id, eval1.user.profile, preview.confirmationId, {
      kind: "codes", explicitYes: true, confirmedTotal: preview.total, stage1Code: preview.stage1Code, actorType: "automated-client",
    });
    check("place replay is idempotent (same order)", replay.id === order.id);
    const cancelled = await cancelOrder(eval1.user.id, order.id);
    check("cancel placed order works", cancelled.status === "CANCELLED");

    // 4) >2000 second confirmation
    const big = await searchCompliantDishes(eval1.user.profile, { city: "Bengaluru", limit: 20 });
    const pricey = big.find((d) => d.price >= 150) ?? big[0];
    await clearCart(eval1.user.id, eval1.user.profile);
    const qtyForBig = Math.max(1, Math.ceil(2100 / pricey.price));
    await addToCart(eval1.user.id, eval1.user.profile, { dishId: pricey.id, qty: Math.min(qtyForBig, 20) });
    const preview2 = await previewOrder(eval1.user.id, eval1.user.profile);
    check("big preview requires second confirm", preview2.requiresSecondConfirm === true && preview2.total > 2000, preview2.total);
    let stage2Code = "";
    try {
      await placeOrder(eval1.user.id, eval1.user.profile, preview2.confirmationId, {
        kind: "codes", explicitYes: true, confirmedTotal: preview2.total, stage1Code: preview2.stage1Code, actorType: "automated-client",
      });
      check("stage1 alone does not place >2000", false, "placed without second");
    } catch (e) {
      check("stage1 alone does not place >2000", e instanceof SecondConfirmationRequiredError, String(e));
      if (e instanceof SecondConfirmationRequiredError) stage2Code = e.stage2Code ?? "";
    }
    check("stage2 code issued after stage1", stage2Code.length > 10);
    const order2 = await placeOrder(eval1.user.id, eval1.user.profile, preview2.confirmationId, {
      kind: "codes", explicitYes: true, confirmedTotal: preview2.total, stage1Code: preview2.stage1Code, stage2Code, explicitSecondYes: true, actorType: "automated-client",
    });
    check("second confirmation places >2000 order", order2.total > 2000);

    // 5) Stale cart after preview
    await clearCart(eval1.user.id, eval1.user.profile);
    await addToCart(eval1.user.id, eval1.user.profile, { dishId: pick.id, qty: 1 });
    const preview3 = await previewOrder(eval1.user.id, eval1.user.profile);
    await addToCart(eval1.user.id, eval1.user.profile, { dishId: pick.id, qty: 1 });
    await expectCode(
      "stale cart place rejected",
      () => placeOrder(eval1.user.id, eval1.user.profile, preview3.confirmationId, {
        kind: "codes", explicitYes: true, confirmedTotal: preview3.total, stage1Code: preview3.stage1Code, actorType: "automated-client",
      }),
      "CONFIRMATION_STALE"
    );

    // 6) Cross-user isolation
    const eval2 = await createEvalUser({ diet: "nonveg", allergens: [], city: "Mumbai", budget: 500 });
    createdUserIds.push(eval2.user.id);
    await clearCart(eval1.user.id, eval1.user.profile);
    await addToCart(eval1.user.id, eval1.user.profile, { dishId: pick.id, qty: 1 });
    const preview4 = await previewOrder(eval1.user.id, eval1.user.profile);
    await expectCode(
      "cross-user place is NOT_FOUND",
      () => placeOrder(eval2.user.id, eval2.user.profile, preview4.confirmationId, {
        kind: "codes", explicitYes: true, confirmedTotal: preview4.total, stage1Code: preview4.stage1Code, actorType: "automated-client",
      }),
      "NOT_FOUND"
    );
    const ownerOrder = await placeOrder(eval1.user.id, eval1.user.profile, preview4.confirmationId, {
      kind: "codes", explicitYes: true, confirmedTotal: preview4.total, stage1Code: preview4.stage1Code, actorType: "automated-client",
    });
    check("owner can still place after cross-user attempt", Boolean(ownerOrder.id));

    // 7) Web signup/login
    const suffix = Date.now().toString(36);
    const signed = await createWebUser({ email: "verify" + suffix + "@twiggy.local", password: "VerifyPass123!", profile: { diet: "jain", city: "Pune", allergens: ["gluten"], budget: 400 } });
    createdUserIds.push(signed.user.id);
    check("web signup creates profile", signed.user.profile.diet === "jain" && signed.user.profile.city === "Pune");
    const logged = await loginWebUser("verify" + suffix + "@twiggy.local", "VerifyPass123!");
    check("web login works", logged.user.id === signed.user.id);
    await expectCode("wrong password rejected", () => loginWebUser("verify" + suffix + "@twiggy.local", "wrong-password"), "UNAUTHORIZED");

    console.log(failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED");
    if (failures > 0) process.exitCode = 1;
  } finally {
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      console.log("cleaned up test users:", createdUserIds.length);
    }
    await prisma.$disconnect();
  }
}

main().catch(async (e) => {
  console.error("FATAL", e);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});