import { AIMessage, AIMessageChunk, type BaseMessage } from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";
import { ChatOllama } from "@langchain/ollama";
import { AppError } from "@/lib/errors";

let envLoadAttempted = false;
function ensureEnvLoaded() {
  if (envLoadAttempted) return;
  envLoadAttempted = true;
  try {
    (process as unknown as { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");
  } catch { /* .env is optional; real environment variables take normally */ }
}

function env(name: string): string {
  ensureEnvLoaded();
  return process.env[name]?.trim() || "";
}

function compatibleModel(): ChatOpenAI {
  // Default: Kilo Gateway free models (anonymous allowed; optional KILO_API_KEY).
  // Any OpenAI-compatible gateway can be substituted purely by env:
  // OPENAI_COMPATIBLE_BASE_URL / OPENAI_COMPATIBLE_API_KEY / OPENAI_COMPATIBLE_MODEL.
  const baseURL = env("OPENAI_COMPATIBLE_BASE_URL") || "https://ai-gateway.kilo.ai/api/v1";
  const model = env("OPENAI_COMPATIBLE_MODEL") || env("KILO_MODEL") || "kilo-auto/free";
  const apiKey = env("OPENAI_COMPATIBLE_API_KEY") || env("KILO_API_KEY");
  return new ChatOpenAI({
    model,
    temperature: 0.2,
    // Force the Chat Completions API: compatible gateways (Kilo, Zen) are not
    // the OpenAI Responses API, whatever the underlying model name suggests.
    useResponsesApi: false,
    // The OpenAI SDK requires a string key when its client is created (lazily,
    // on first request). Kilo's anonymous free tier needs no real key.
    apiKey: apiKey || "anonymous",
    configuration: { baseURL },
  });
}

function zenModel(): ChatOpenAI {
  const key = env("OPENCODE_ZEN_API_KEY");
  if (!key) throw new AppError("AI_NOT_CONFIGURED", "AI_PROVIDER=zen requires OPENCODE_ZEN_API_KEY", 503);
  const baseURL = env("OPENCODE_ZEN_BASE_URL") || "https://opencode.ai/inference/openai/v1";
  const model = env("OPENCODE_ZEN_MODEL") || "muse-ember-1.1-free";
  return new ChatOpenAI({
    model,
    temperature: 0.2,
    useResponsesApi: false,
    apiKey: key,
    configuration: { baseURL },
  });
}

export function getConfiguredProviderName(): string {
  ensureEnvLoaded();
  const choice = (env("AI_PROVIDER") || "auto").toLowerCase();
  if (choice === "google") return "google";
  if (choice === "zen") return "zen";
  if (choice === "compatible" || choice === "openai-compatible" || choice === "kilo") return "compatible";
  if (env("OPENAI_COMPATIBLE_BASE_URL") || env("OPENAI_COMPATIBLE_MODEL") || env("KILO_MODEL") || env("KILO_API_KEY")) return "compatible";
  if (env("OPENCODE_ZEN_API_KEY")) return "zen";
  return "compatible"; // Kilo anonymous free default
}

export function isAiConfigured(): boolean {
  const name = getConfiguredProviderName();
  if (name === "compatible") return true; // anonymous free tier allowed; key optional
  if (name === "zen") return Boolean(env("OPENCODE_ZEN_API_KEY"));
  return false; // google direct is no longer wired (see getChatModel)
}

export function getChatModel(): ChatOpenAI {
  const name = getConfiguredProviderName();
  if (name === "zen") return zenModel();
  if (name === "google") {
    throw new AppError(
      "AI_NOT_CONFIGURED",
      "AI_PROVIDER=google is no longer supported: Google direct was removed in the LangGraph refactor. Use AI_PROVIDER=compatible with an OpenAI-compatible endpoint (e.g. the Kilo gateway) instead.",
      503
    );
  }
  return compatibleModel();
}

export function getOllamaBaseUrl(): string {
  return env("OLLAMA_BASE_URL") || "http://127.0.0.1:11434";
}

export function getOllamaModelName(): string {
  return env("OLLAMA_MODEL") || "llama3.1:8b";
}

export function getOllamaModel(): ChatOllama {
  return new ChatOllama({ baseUrl: getOllamaBaseUrl(), model: getOllamaModelName(), temperature: 0.2 });
}

export async function isOllamaHealthy(): Promise<boolean> {
  try {
    const resp = await fetch(getOllamaBaseUrl() + "/api/tags", { signal: AbortSignal.timeout(3000) });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { models?: Array<{ name?: string }> };
    const names = (data.models ?? []).map((m) => m.name ?? "");
    return names.includes(getOllamaModelName());
  } catch {
    return false;
  }
}

/**
 * Invoke the primary model; on failure (before any tool side-effect from this
 * call), retry the same messages on a healthy local Ollama model.
 */
export async function invokeWithFallback(messages: unknown[], tools?: unknown[]): Promise<any> {
  const primary = getChatModel() as unknown as { bindTools?: (t: unknown[]) => { invoke: (m: unknown[]) => Promise<unknown> }; invoke: (m: unknown[]) => Promise<unknown> };
  const boundPrimary = tools && tools.length > 0 && primary.bindTools ? primary.bindTools(tools) : primary;
  try {
    return await boundPrimary.invoke(messages);
  } catch (primaryError) {
    if (await isOllamaHealthy()) {
      const ollama = getOllamaModel() as unknown as { bindTools?: (t: unknown[]) => { invoke: (m: unknown[]) => Promise<unknown> }; invoke: (m: unknown[]) => Promise<unknown> };
      const boundOllama = tools && tools.length > 0 && ollama.bindTools ? ollama.bindTools(tools) : ollama;
      try {
        return await boundOllama.invoke(messages);
      } catch (ollamaError) {
        throw new Error("Primary provider failed (" + String((primaryError as Error)?.message ?? primaryError).slice(0, 200) + "); Ollama fallback also failed (" + String((ollamaError as Error)?.message ?? ollamaError).slice(0, 200) + ")");
      }
    }
    throw primaryError;
  }
}
function chunkText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : ""))
      .join("");
  }
  return "";
}

interface Streamable {
  bindTools?: (t: unknown[]) => Streamable;
  stream?: (m: unknown[]) => Promise<AsyncIterable<unknown>>;
  invoke: (m: unknown[]) => Promise<unknown>;
}

/**
 * Consume a model response. When the runnable supports .stream(), tokens are
 * forwarded to onDelta as they arrive and the chunks are merged back into one
 * AIMessage (including streamed tool call fragments). Otherwise falls back to
 * a single invoke().
 */
async function runModel(runnable: Streamable, messages: unknown[], onDelta?: (delta: string) => void): Promise<{ message: BaseMessage; sawChunk: boolean }> {
  if (typeof runnable.stream === "function") {
    let acc: AIMessageChunk | null = null;
    let sawChunk = false;
    const iterable = await runnable.stream(messages);
    for await (const raw of iterable) {
      const chunk = raw as AIMessageChunk;
      sawChunk = true;
      const text = chunkText(chunk.content);
      if (text) onDelta?.(text);
      acc = acc ? acc.concat(chunk) : chunk;
    }
    if (!acc) throw new Error("Model stream ended without any chunks");
    const message = new AIMessage({
      content: acc.content,
      tool_calls: acc.tool_calls ?? [],
      additional_kwargs: acc.additional_kwargs,
      response_metadata: acc.response_metadata,
      usage_metadata: acc.usage_metadata,
      id: acc.id,
    });
    return { message, sawChunk };
  }
  const msg = (await runnable.invoke(messages)) as BaseMessage;
  return { message: msg, sawChunk: false };
}

export interface StreamWithFallbackResult {
  message: BaseMessage;
  /** Number of provider calls made (1 = primary only, 2 = primary failed + Ollama). */
  calls: number;
  provider: "primary" | "ollama";
}

/**
 * P4: stream the primary model's reply; only if the primary fails before any
 * chunk arrives, retry the same messages on a healthy local Ollama model.
 */
export async function streamWithFallback(
  messages: unknown[],
  tools?: unknown[],
  onDelta?: (delta: string) => void,
): Promise<StreamWithFallbackResult> {
  const primaryRaw = getChatModel() as unknown as Streamable;
  const primary = tools && tools.length > 0 && primaryRaw.bindTools ? primaryRaw.bindTools(tools) : primaryRaw;
  let sawAnyChunk = false;
  const trackedDelta = (delta: string) => {
    sawAnyChunk = true;
    onDelta?.(delta);
  };
  // Tool-call-only chunks never call onDelta, so wrap the stream itself by
  // running our own loop via runModel; detect failure-after-chunks via a flag
  // set by a lightweight wrapper around the iterable.
  const markChunks = (r: Streamable): Streamable => {
    if (typeof r.stream !== "function") return r;
    return {
      invoke: r.invoke,
      bindTools: r.bindTools,
      stream: async (m: unknown[]) => {
        const inner = await r.stream!(m);
        return {
          async *[Symbol.asyncIterator]() {
            for await (const chunk of inner) {
              sawAnyChunk = true;
              yield chunk;
            }
          },
        };
      },
    };
  };
  const primaryStream: Streamable = primary.stream
    ? { invoke: primary.invoke, bindTools: primary.bindTools, stream: primary.stream.bind(primary) }
    : primary;
  try {
    const { message } = await runModel(markChunks(primaryStream), messages, trackedDelta);
    return { message, calls: 1, provider: "primary" };
  } catch (primaryError) {
    if (sawAnyChunk) throw primaryError; // text/tool chunks already reached the client; don't mix providers
    if (await isOllamaHealthy()) {
      const ollamaRaw = getOllamaModel() as unknown as Streamable;
      const ollama = tools && tools.length > 0 && ollamaRaw.bindTools ? ollamaRaw.bindTools(tools) : ollamaRaw;
      try {
        const { message } = await runModel(ollama, messages, onDelta);
        return { message, calls: 2, provider: "ollama" };
      } catch (ollamaError) {
        throw new Error(
          "Primary provider failed (" + String((primaryError as Error)?.message ?? primaryError).slice(0, 200) +
          "); Ollama fallback also failed (" + String((ollamaError as Error)?.message ?? ollamaError).slice(0, 200) + ")"
        );
      }
    }
    throw primaryError;
  }
}
