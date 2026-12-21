import { END, START, StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { isAIMessage } from "@langchain/core/messages";
import type { UserDTO } from "@/lib/core/users";
import { GenieState, type GenieStateType } from "./state";
import { createGenieNodes } from "./nodes";

/**
 * Builds the per-turn Genie graph:
 * START -> consentGate -> (finalText ? finalize : agent)
 * agent -> (last AIMessage has tool_calls ? tools : finalize) -> END
 * tools -> agent
 *
 * Compiled without a checkpointer: state is per-turn only, history is
 * passed in via the initial state on every invocation.
 */
export function createGenieGraph(deps: { user: UserDTO }) {
  const nodes = createGenieNodes(deps);
  return new StateGraph(GenieState)
    .addNode("consentGate", nodes.consentGate)
    .addNode("agent", nodes.agent)
    .addNode("tools", new ToolNode(nodes.tools))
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