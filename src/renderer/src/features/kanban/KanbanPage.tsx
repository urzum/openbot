import { KANBAN_CAPABILITY } from "@openbot/contracts/team-protocol/kanban-v1";
import { KanbanView } from "@openbot/ui/features/kanban/KanbanView";
import type { KanbanCustomer } from "@openbot/ui/features/kanban/kanban-model";
import { createSignal, onCleanup, Show } from "solid-js";
import { appPort } from "../../app-port";
import { useAgents } from "../agents/agents-context";
import { desktopCrmHost } from "../crm/crm-port";
import { serverCanAdminister } from "../servers/server-capabilities";
import { useServers } from "../servers/servers-context";
import { createKanbanController } from "./kanban-controller";
import { desktopKanbanHost } from "./kanban-port";

const CUSTOMER_PAGES = 10;
const CUSTOMER_REFRESH_MS = 60_000;

function createCustomers(serverId: string): () => readonly KanbanCustomer[] {
  const host = desktopCrmHost(serverId);
  const [customers, setCustomers] = createSignal<readonly KanbanCustomer[]>([]);
  let disposed = false;
  async function load(): Promise<void> {
    const loaded: KanbanCustomer[] = [];
    try {
      let after: number | undefined;
      for (let page = 0; page < CUSTOMER_PAGES; page += 1) {
        const result = await host.customers(after);
        for (const customer of result.customers)
          loaded.push({
            id: customer.id,
            name: customer.name,
            contactName: customer.contactName,
            contactEmail: customer.contactEmail,
            phone: customer.phone,
            taxId: customer.taxId,
            address: customer.address,
          });
        if (result.next === null) break;
        after = result.next;
      }
    } catch {
      return;
    }
    if (!disposed) setCustomers(loaded);
  }
  const timer = setInterval(() => void load(), CUSTOMER_REFRESH_MS);
  onCleanup(() => {
    disposed = true;
    clearInterval(timer);
  });
  void load();
  return customers;
}

export function KanbanScreen(props: { serverId: string }) {
  const { agentList } = useAgents();
  const kanban = createKanbanController(desktopKanbanHost(props.serverId));
  const customers = createCustomers(props.serverId);
  return (
    <div class="kanban-embedded">
      <KanbanView
        data={kanban.data()}
        agents={agentList()}
        customers={customers()}
        apply={kanban.apply}
        openUrl={(url) => void appPort().openUrl(url)}
      />
    </div>
  );
}

export function KanbanPage(props: { serverId: string }) {
  const { servers } = useServers();
  const allowed = () =>
    serverCanAdminister(
      servers().find((server) => server.id === props.serverId),
      KANBAN_CAPABILITY,
    );
  return (
    <Show when={allowed() ? props.serverId : null} keyed>
      {(serverId) => (
        <div class="kanban-window-page">
          <KanbanScreen serverId={serverId} />
        </div>
      )}
    </Show>
  );
}
