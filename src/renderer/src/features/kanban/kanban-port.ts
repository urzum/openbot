import type { KanbanApplyResult, KanbanChange, KanbanSnapshot } from "@openbot/contracts/ipc";

export interface KanbanHost {
  snapshot(): Promise<KanbanSnapshot>;
  apply(change: KanbanChange): Promise<KanbanApplyResult>;
}

export function desktopKanbanHost(serverId: string): KanbanHost {
  const api = () => window.openbot.kanban;
  return {
    snapshot: () => api().snapshot(serverId),
    apply: (change) => api().apply(change, serverId),
  };
}
