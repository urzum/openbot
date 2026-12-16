import { KANBAN_CAPABILITY, KANBAN_ROUTES } from "@openbot/contracts/team-protocol/kanban-v1";
import { sourceText } from "@openbot/i18n/source";
import { decodeRemoteKanbanApplyResult, decodeRemoteKanbanSnapshot } from "@openbot/team-client/kanban-decoding";
import { Effect } from "effect";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { KanbanOperations } from "../../backend/urzum/kanban-handle";
import type { ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import type { IpcGroupHandlers } from "./define-ipc-group";
import { parseKanbanChange } from "./kanban-inputs";
import { scopedHandler, scopedQueryHandler } from "./scoped-handler";

interface KanbanRemoteServers {
  supportsCapability(serverId: string, capability: typeof KANBAN_CAPABILITY): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

interface KanbanIpcDependencies {
  kanban: KanbanOperations;
  remoteServers: KanbanRemoteServers;
}

export function kanbanIpcHandlers({ kanban, remoteServers }: KanbanIpcDependencies): Pick<IpcGroupHandlers, "kanban"> {
  function remote<T>(serverId: string, path: string, decoder: ResponseDecoder<T>, body: unknown): Promise<T> {
    if (!remoteServers.supportsCapability(serverId, KANBAN_CAPABILITY))
      throw new Error(sourceText("error.kanban.serverTooOld"));
    return runCauseEffect(remoteServers.request(serverId, path, decoder, { method: "POST", body }));
  }
  return {
    kanban: {
      snapshot: scopedQueryHandler({
        local: () => Effect.runPromise(kanban.snapshot()),
        remote: (serverId) => remote(serverId, KANBAN_ROUTES.snapshot, decodeRemoteKanbanSnapshot, {}),
      }),
      apply: scopedHandler(parseKanbanChange, {
        local: (change) => Effect.runPromise(kanban.apply(change)),
        remote: (change, serverId) => remote(serverId, KANBAN_ROUTES.apply, decodeRemoteKanbanApplyResult, change),
      }),
    },
  };
}
