import { Annotation, MessagesAnnotation } from "@langchain/langgraph";

/**
 * Per-turn Genie graph state. Stateless across turns: the client passes the
 * full conversation history in as `messages` on every runGenieTurn call, and
 * the graph is compiled without a checkpointer.
 */
export const GenieState = Annotation.Root({
  ...MessagesAnnotation.spec,
  userId: Annotation<string>,
  profileJson: Annotation<string>,
  clientEventJson: Annotation<string>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  placedOrder: Annotation<any>({
    reducer: (a, b) => b ?? a,
    default: () => null,
  }),
  finalText: Annotation<string>({
    reducer: (a, b) => b || a,
    default: () => "",
  }),
});

export type GenieStateType = (typeof GenieState)["State"];