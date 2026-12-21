import {
  AIMessage,
  HumanMessage,
  isAIMessage,
  isToolMessage,
  type BaseMessage,
} from "@langchain/core/messages";
import { getChatModel } from "@/lib/ai/provider";
import { createGenieGraph, type GenieGraph } from "@/lib/ai/graph/graph";
import { messageText } from "@/lib/ai/graph/nodes";
import type { UserDTO } from "@/lib/core/users";
import { AppError } from "@/lib/errors";

export { classifyExplicitYes, GENIE_SYSTEM_PROMPT } from "@/lib/ai/graph/nodes";

export interface ChatMessageInput {
  id?: string;
  role: "user" | "assistant" | "system";
  content: string;
}

type GenieClientEvent = { type: "confirm"; confirmationId?: string } | null;

function ndjsonStream(events: AsyncIterable<Record<string, unknown>>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const ev of events) {
          controller.enqueue(encoder.encode(JSON.stringify(ev) + "\n"));
        }
      } catch (e) {
        const err = e instanceof AppError ? { error: e.code, message: e.message } : { error: "INTERNAL_ERROR", message: "Genie failed" };
        controller.enqueue(encoder.encode(JSON.stringify({ type: "error", ...err }) + "\n"));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" } });
}

function parseToolResult(raw: string): unknown {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "string" ? parsed.slice(0, 600) : parsed;
  } catch {
    return raw.slice(0, 600);
  }
}

async function* eventsFromGraph(
  graph: GenieGraph,
  initialState: Parameters<GenieGraph["stream"]>[0]
): AsyncGenerator<Record<string, unknown>> {
  let lastUsage: unknown = null;
  let placedEmitted = false;
  const stream = await graph.stream(initialState, { streamMode: "updates", recursionLimit: 30 });
  for await (const chunk of stream) {
    const updates = chunk as unknown as Record<string, Record<string, unknown> | null>;
    for (const [nodeName, update] of Object.entries(updates)) {
      if (!update || typeof update !== "object") continue;
      if (nodeName === "consentGate" && update.placedOrder && !placedEmitted) {
        placedEmitted = true;
        yield { type: "order-placed", order: update.placedOrder };
      }
      const msgs = (Array.isArray(update.messages) ? update.messages : []) as BaseMessage[];
      for (const msg of msgs) {
        if (isAIMessage(msg)) {
          if (msg.usage_metadata) lastUsage = msg.usage_metadata;
          for (const tc of msg.tool_calls ?? []) {
            yield { type: "tool-call", toolName: tc.name, args: tc.args };
          }
          const text = messageText(msg);
          // Suppress pre-tool narration: messages that call tools often repeat
          // themselves in the final answer, which duplicated text in the UI.
          if (text && !(msg.tool_calls && msg.tool_calls.length > 0)) yield { type: "text", text };
        } else if (isToolMessage(msg)) {
          const toolName = (msg as unknown as { name?: string }).name ?? "tool";
          yield { type: "tool-result", toolName, result: parseToolResult(messageText(msg)) };
        }
      }
    }
  }
  yield { type: "finish", usage: lastUsage ?? null };
}

export async function runGenieTurn(input: {
  user: UserDTO;
  messages: ChatMessageInput[];
  clientEvent?: GenieClientEvent;
}): Promise<Response> {
  const user = input.user;
  const profile = user.profile;
  // Eager provider validation (as before): configuration errors such as
  // AI_PROVIDER=zen without a key throw AppError 503 here, before any
  // streaming or consent work, so the route can answer with jsonError.
  getChatModel();

  const graph = createGenieGraph({ user });
  const history: BaseMessage[] = input.messages
    .filter((m) => m.role !== "system")
    .map((m) =>
      m.role === "assistant"
        ? new AIMessage({ content: m.content, id: m.id })
        : new HumanMessage({ content: m.content, id: m.id })
    );

  const initialState = {
    messages: history,
    userId: user.id,
    profileJson: JSON.stringify({ diet: profile.diet, allergens: profile.allergens, city: profile.city, budget: profile.budget }),
    clientEventJson: JSON.stringify(input.clientEvent ?? null),
    placedOrder: null,
    finalText: "",
  };

  return ndjsonStream(eventsFromGraph(graph, initialState));
}