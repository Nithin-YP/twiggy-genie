import { HumanMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { invokeWithFallback, getConfiguredProviderName, isAiConfigured } from "@/lib/ai/provider";

async function main() {
  console.log("configured:", isAiConfigured(), "provider:", getConfiguredProviderName());
  const weatherTool = tool(
    async ({ city }: { city: string }) => JSON.stringify({ city, temperatureC: 29 }),
    { name: "room_temperature", description: "Get the current room temperature for a city", schema: z.object({ city: z.string() }) }
  );
  const response: any = await invokeWithFallback(
    [new HumanMessage("Use the room_temperature tool for Bengaluru, then answer with exactly the temperature it returns.")],
    [weatherTool]
  );
  const contentText = typeof response.content === "string" ? response.content : JSON.stringify(response.content);
  console.log("TEXT:", JSON.stringify(contentText));
  console.log("TOOL CALLS:", JSON.stringify((response.tool_calls ?? []).map((t: any) => ({ name: t.name, args: t.args }))));
  console.log("MODEL:", response.model_name ?? response.response_metadata?.model_name ?? "unknown");
}
main().catch((e) => { console.log("ERROR:", String((e as Error)?.message ?? e).slice(0, 700)); process.exitCode = 1; });