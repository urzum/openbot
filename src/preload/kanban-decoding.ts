import { isKanbanApplyResult, isKanbanSnapshot } from "@openbot/contracts/ipc";
import { guardedDecoder } from "@openbot/contracts/ipc-decoding";

export const decodeKanbanSnapshot = guardedDecoder(isKanbanSnapshot, "Kanban snapshot response");
export const decodeKanbanApplyResult = guardedDecoder(isKanbanApplyResult, "Kanban change response");
