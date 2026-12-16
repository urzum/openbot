import { Effect } from "effect";
import { KanbanError, type KanbanOperations } from "./kanban-handle";
import { KanbanStore, type KanbanStoreOptions } from "./kanban-store";

export type KanbanHandle = KanbanOperations & { close(): Effect.Effect<void> };

function attempt<A>(work: () => A): Effect.Effect<A, KanbanError> {
  return Effect.try({ try: work, catch: (cause) => cause }).pipe(
    Effect.catch((cause) => (cause instanceof KanbanError ? Effect.fail(cause) : Effect.die(cause))),
  );
}

export const createKanban = Effect.fn("createKanban")(function* (dependencies: KanbanStoreOptions) {
  const store = yield* Effect.sync(() => new KanbanStore(dependencies));
  return {
    snapshot: Effect.fn("Kanban.snapshot")(function* () {
      return yield* attempt(() => store.snapshot());
    }),
    apply: Effect.fn("Kanban.apply")(function* (change) {
      return yield* attempt(() => store.apply(change));
    }),
    close: () => Effect.sync(() => store.close()),
  } satisfies KanbanHandle;
});
