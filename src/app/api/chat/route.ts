import { getRequestUser, jsonError, readJson, str } from "@/lib/api-helpers";
import { runGenieTurn, type ChatMessageInput } from "@/lib/ai/genie";

export async function POST(request: Request) {
  try {
    const user = await getRequestUser(request);
    const body = await readJson(request);
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages: ChatMessageInput[] = rawMessages
      .filter((m) => m && typeof m === "object")
      .map((m: any) => ({
        id: typeof m.id === "string" ? m.id : undefined,
        role: m.role === "assistant" || m.role === "system" ? m.role : "user",
        content: typeof m.content === "string" ? m.content : "",
      }))
      .filter((m) => m.content.length > 0);
    const ev = body.clientEvent && typeof body.clientEvent === "object" ? (body.clientEvent as Record<string, unknown>) : null;
    const clientEvent = ev?.type === "confirm"
      ? { type: "confirm" as const, confirmationId: str(ev.confirmationId) }
      : null;
    const res = await runGenieTurn({ user, messages, clientEvent });
    return res;
  } catch (error) {
    return jsonError(error);
  }
}