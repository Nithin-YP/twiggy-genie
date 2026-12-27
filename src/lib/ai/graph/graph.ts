import { END, START, StateGraph } from "@langchain/langgraph";
import { isAIMessage } from "@langchain/core/messages";
import type { UserDTO } from "@/lib/core/users";
import { GenieState, type GenieStateType } from "./state";
import { createGenieNodes, type GenieCounters } from "./nodes";

/**
 * Builds the per-turn Genie graph:
 * START -> consentGate -> (finalText ? finalize : agent)
 * agent -> (last AIMessage has tool_calls ? tools : finalize) -> END
 * tools -> agent
 *
 * The tools node is a small custom node (not the prebuilt ToolNode) so it can
 * emit readable step/tool/cart/offer events, enforce read-only turns in code
 * and refresh cart/offer/preview events as soon as each tool returns.
 *
 * Compiled without a checkpointer: state is per-turn only, history is
 * passed in via the initial state on every invocation.
 */
export function createGenieGraph(deps: { user: UserDTO; emit?: (event: Record<string, unknown>) => void; counters?: GenieCounters }) {
  const nodes = createGenieNodes(deps);
  return new StateGraph(GenieState)
    .addNode("consentGate", nodes.consentGate)
    .addNode("agent", nodes.agent)
    .addNode("tools", nodes.tools)
    .addNode("finalize", nodes.finalize)
    .addEdge(START, "consentGate")
    .addConditionalEdges("consentGate", (state: GenieStateType) => (state.finalText ? "finalize" : "agent"))
    .addConditionalEdges(
      "agent",
      (state: GenieStateType) => {
        const last = state.messages[state.messages.length - 1];
        return last && isAIMessage(last) && (last.tool_calls?.length ?? 0) > 0 ? "tools" : "finalize";
      },
      ["tools", "finalize"]
    )
    .addEdge("tools", "agent")
    .addEdge("finalize", END)
    .compile();
}

export const buildGenieGraph = createGenieGraph;

export type GenieGraph = ReturnType<typeof createGenieGraph>;
