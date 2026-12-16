import type { KanbanApplyResult, KanbanChange, KanbanSnapshot } from "@openbot/contracts/ipc";
import { type Effect, Schema } from "effect";

export class KanbanError extends Schema.TaggedError<KanbanError>()("KanbanError", {
  code: Schema.Literals(["missing", "refused"]),
  message: Schema.String,
}) {}

export interface KanbanOperations {
  snapshot(): Effect.Effect<KanbanSnapshot, KanbanError>;
  apply(change: KanbanChange): Effect.Effect<KanbanApplyResult, KanbanError>;
}
