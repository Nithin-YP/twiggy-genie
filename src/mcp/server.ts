import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getMenu, searchRestaurants } from "@/lib/core/catalog";
import { addToCart, cityWarningFor, getCartView } from "@/lib/core/cart";
import {
  cancelOrder,
  getOrder,
  parsePlaceProofJson,
  placeOrder,
  previewOrder,
} from "@/lib/core/confirmations";
import type { UserDTO } from "@/lib/core/users";
import { AppError, SecondConfirmationRequiredError } from "@/lib/errors";

type TextToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

function okResult(result: unknown): TextToolResult {
  return { content: [{ type: "text", text: JSON.stringify(result) }] };
}

function errorResult(payload: Record<string, unknown>): TextToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(payload) }] };
}

async function runTool(fn: () => Promise<unknown>): Promise<TextToolResult> {
  try {
    return okResult(await fn());
  } catch (err) {
    if (err instanceof SecondConfirmationRequiredError) {
      return errorResult({
        error: err.code,
        message: err.message,
        confirmationId: err.confirmationId,
        total: err.total,
        stage2Code: err.stage2Code,
        requiresSecondConfirm: true,
      });
    }
    if (err instanceof AppError) {
      return errorResult({
        error: err.code,
        message: err.message,
        details: err.details,
      });
    }
    throw err;
  }
}

export function createTwiggyMcpServer(user: UserDTO): McpServer {
  const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
  const userId = user.id;
  const profile = user.profile;

  server.tool(
    "search_restaurants",
    "Search restaurants for the signed-in user, applying the user profile where relevant. Supports city, cuisine, free-text query, vegOnly, maxPrice, maxEtaMins, minRating, sort (rating|eta|price), openOnly, limit and offset.",
    {
      city: z.string().optional(),
      cuisine: z.string().optional(),
      query: z.string().optional(),
      vegOnly: z.boolean().optional(),
      maxPrice: z.number().int().optional(),
      maxEtaMins: z.number().int().optional(),
      minRating: z.number().optional(),
      sort: z.enum(["rating", "eta", "price"]).optional(),
      openOnly: z.boolean().optional(),
      limit: z.number().int().optional(),
      offset: z.number().int().optional(),
    },
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async (args) =>
      runTool(() =>
        searchRestaurants(profile, {
          city: args.city,
          cuisine: args.cuisine,
          query: args.query,
          vegOnly: args.vegOnly,
          maxPrice: args.maxPrice,
          maxEtaMins: args.maxEtaMins,
          minRating: args.minRating,
          sort: args.sort,
          openOnly: args.openOnly,
          limit: args.limit,
          offset: args.offset,
        })
      )
  );

  server.tool(
    "get_menu",
    "Get the menu for a restaurant for the signed-in user, including per-dish compliance with the user profile.",
    {
      restaurantId: z.string(),
    },
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async (args) => runTool(() => getMenu(args.restaurantId, profile))
  );

  server.tool(
    "add_to_cart",
    "Add a dish to the signed-in user's cart. Quantity must be a positive integer. An optional idempotencyKey makes retries safe.",
    {
      dishId: z.string(),
      qty: z.number().int(),
      idempotencyKey: z.string().optional(),
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async (args) =>
      runTool(() =>
        addToCart(
          userId,
          profile,
          {
            dishId: args.dishId,
            qty: args.qty,
            idempotencyKey: args.idempotencyKey,
          },
          { cityPolicy: "warn" }
        )
      )
  );

  server.tool(
    "view_cart",
    "View the signed-in user's current cart with pricing and ETA.",
    {},
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async () => runTool(() => getCartView(userId, profile))
  );

  server.tool(
    "preview_order",
    "Preview the current cart and create an order confirmation (confirmationId, stage1Code, totals and expiry). Surface the total to the user and obtain explicit yes before place_order. Preview alone is not consent: previewing does not place the order and does not authorise placing it; a separate place_order call with explicitYes, confirmedTotal and stage1Code is required.",
    {},
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async () => runTool(() => previewOrder(userId, profile, { cityPolicy: "warn" }))
  );

  server.tool(
    "place_order",
    "Place the order for a previewed confirmation. Preview alone is not consent. place_order needs explicitYes=true plus confirmedTotal equal to the preview total plus stage1Code from preview_order (and confirmationId from preview_order). Orders above 2000 need a second submission with stage2Code from the SECOND_CONFIRMATION_REQUIRED response plus explicitSecondYes=true: submit once without stage2Code, surface the returned total/stage2Code to the user, obtain a second explicit yes, then submit again with stage2Code and explicitSecondYes.",
    {
      confirmationId: z.string(),
      explicitYes: z.boolean().optional(),
      confirmedTotal: z.number().optional(),
      stage1Code: z.string().optional(),
      stage2Code: z.string().optional(),
      explicitSecondYes: z.boolean().optional(),
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async (args) =>
      runTool(async () => {
        const proof = parsePlaceProofJson(args);
        proof.actorType = user.isEval ? "automated-client" : "mcp-client";
        const order = await placeOrder(userId, profile, args.confirmationId, proof, { cityPolicy: "warn" });
        // P2: MCP never hard-blocks cross-city orders, but always warns clearly.
        const warning = cityWarningFor(profile, order.city);
        return warning ? { ...order, cityWarning: warning } : order;
      })
  );

  server.tool(
    "track_order",
    "Track one of the signed-in user's orders by orderId, returning its current (simulated) status and ETA.",
    {
      orderId: z.string(),
    },
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async (args) => runTool(() => getOrder(userId, args.orderId))
  );

  server.tool(
    "cancel_order",
    "Cancel one of the signed-in user's orders by orderId, if it is still cancellable. An optional reason may be supplied.",
    {
      orderId: z.string(),
      reason: z.string().optional(),
    },
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    async (args) => runTool(() => cancelOrder(userId, args.orderId))
  );

  return server;
}
