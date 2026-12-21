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