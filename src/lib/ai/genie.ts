import {
  AIMessage,
  HumanMessage,
  type BaseMessage,
} from "@langchain/core/messages";
import { getChatModel } from "@/lib/ai/provider";
import { createGenieGraph, type GenieGraph } from "@/lib/ai/graph/graph";
import type { GenieCounters } from "@/lib/ai/graph/nodes";
import type { UserDTO } from "@/lib/core/users";
import { AppError } from "@/lib/errors";

export { classifyExplicitYes, GENIE_SYSTEM_PROMPT } from "@/lib/ai/graph/nodes";

export interface ChatMessageInput {
  id?: string;
  role: "user" | "assistant" | "system";
  content: string;
}

/** Single-consumer async event queue powering the NDJSON response stream. */
function createEventQueue<T>() {
  const items: T[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const notify = () => {
    if (wake) {
      const w = wake;
      wake = null;
      w();
    }
  };
  return {
    push(item: T) {
      if (closed) return;
      items.push(item);
      notify();
    },
    close() {
      closed = true;
      notify();
    },
    async *iterate(): AsyncGenerator<T> {
      for (;;) {
        while (items.length > 0) yield items.shift() as T;
        if (closed) return;
        await new Promise<void>((resolve) => { wake = resolve; });
      }
    },
  };
}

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
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function runGenieTurn(input: {
  user: UserDTO;
  messages: ChatMessageInput[];
}): Promise<Response> {
  const user = input.user;
  const profile = user.profile;
  const startedAt = Date.now();
  // Eager provider validation (as before): configuration errors such as
  // AI_PROVIDER=zen without a key throw AppError 503 here, before any
  // streaming or consent work, so the route can answer with jsonError.
  getChatModel();

  const queue = createEventQueue<Record<string, unknown>>();
  const emit = (event: Record<string, unknown>) => queue.push(event);
  const counters: GenieCounters = { modelCalls: 0, toolCalls: 0 };
  const graph: GenieGraph = createGenieGraph({ user, emit, counters });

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
    placedOrder: null,
    finalText: "",
  };

  // P4: a readable step is emitted immediately (before the model even starts),
  // so the UI never sits on an anonymous spinner for the whole wait.
  emit({ type: "step", id: "start", label: "Understanding your request" });

  void (async () => {
    let usage: unknown = null;
    try {
      const finalState = (await graph.invoke(initialState, { recursionLimit: 30 })) as {
        messages?: BaseMessage[];
      };
      for (const msg of finalState.messages ?? []) {
        const maybeUsage = (msg as unknown as { usage_metadata?: unknown }).usage_metadata;
        if (maybeUsage) usage = maybeUsage;
      }
    } catch (e) {
      const err = e instanceof AppError
        ? { error: e.code, message: e.message }
        : { error: "INTERNAL_ERROR", message: "Genie failed" };
      emit({ type: "error", ...err });
    } finally {
      const elapsedMs = Date.now() - startedAt;
      const summary = { elapsedMs, modelCalls: counters.modelCalls, toolCalls: counters.toolCalls, userId: user.id };
      // Lightweight structured timing log (no message content, no secrets).
      console.log("[genie] turn " + JSON.stringify(summary));
      emit({ type: "finish", usage, elapsedMs, modelCalls: counters.modelCalls, toolCalls: counters.toolCalls });
      queue.close();
    }
  })();

  return ndjsonStream(queue.iterate());
}
