import { getRequestUser, jsonError, readJson } from "@/lib/api-helpers";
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
    // Order confirmation is verified server-side from the user's own words
    // and Genie's last question; the request body cannot assert consent.
    const res = await runGenieTurn({ user, messages });
    return res;
  } catch (error) {
    return jsonError(error);
  }
}