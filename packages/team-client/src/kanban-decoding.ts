import { isKanbanApplyResult, isKanbanSnapshot } from "@openbot/contracts/ipc";
import { guardedDecoder } from "@openbot/contracts/ipc-decoding";

export const decodeRemoteKanbanSnapshot = guardedDecoder(isKanbanSnapshot, "remote Kanban snapshot");
export const decodeRemoteKanbanApplyResult = guardedDecoder(isKanbanApplyResult, "remote Kanban change result");
