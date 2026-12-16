import { isKanbanChange, type KanbanChange } from "@openbot/contracts/ipc";

export function parseKanbanChange(value: unknown): KanbanChange {
  if (!isKanbanChange(value)) throw new Error("Invalid Kanban change.");
  return value;
}
