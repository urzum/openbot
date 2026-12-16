import type { KanbanApplyResult, KanbanChange, KanbanSnapshot } from "@openbot/contracts/ipc";
import { toast } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createSignal, onCleanup } from "solid-js";
import type { KanbanHost } from "./kanban-port";

const REFRESH_MS = 30_000;

export interface KanbanController {
  data: () => KanbanSnapshot | undefined;
  apply: (change: KanbanChange) => Promise<KanbanApplyResult | null>;
}

export function createKanbanController(host: KanbanHost): KanbanController {
  const { t, errorMessage } = useText();
  const [data, setData] = createSignal<KanbanSnapshot>();
  let run = 0;
  let disposed = false;

  async function load(): Promise<void> {
    const current = ++run;
    try {
      const snapshot = await host.snapshot();
      if (!disposed && current === run) setData(snapshot);
    } catch (error) {
      if (!disposed && current === run && data() === undefined)
        toast.error(errorMessage(error, t("kanban.page.loadFailed")));
    }
  }

  async function apply(change: KanbanChange): Promise<KanbanApplyResult | null> {
    try {
      const result = await host.apply(change);
      if (!disposed) await load();
      return result;
    } catch (error) {
      if (disposed) return null;
      toast.error(errorMessage(error, t("kanban.page.failed")));
      await load();
      return null;
    }
  }

  const timer = setInterval(() => void load(), REFRESH_MS);
  onCleanup(() => {
    disposed = true;
    clearInterval(timer);
  });
  void load();
  return { data, apply };
}
