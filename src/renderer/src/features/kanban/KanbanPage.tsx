import { KANBAN_CAPABILITY } from "@openbot/contracts/team-protocol/kanban-v1";
import { KanbanView } from "@openbot/ui/features/kanban/KanbanView";
import { cnpjDigits, type KanbanAddressResult, type KanbanCustomer } from "@openbot/ui/features/kanban/kanban-model";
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

interface BrasilApiCompany {
  descricao_tipo_de_logradouro?: unknown;
  logradouro?: unknown;
  numero?: unknown;
  complemento?: unknown;
  bairro?: unknown;
  municipio?: unknown;
  uf?: unknown;
  cep?: unknown;
}

function part(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function companyAddress(company: BrasilApiCompany): string {
  const street = [part(company.descricao_tipo_de_logradouro), part(company.logradouro)].filter(Boolean).join(" ");
  const number = part(company.numero);
  const complement = part(company.complemento);
  const cityState = [part(company.municipio), part(company.uf)].filter(Boolean).join("/");
  const cep = part(company.cep);
  return [
    [street, number].filter(Boolean).join(", "),
    complement,
    part(company.bairro),
    cityState,
    cep === "" ? "" : `CEP ${cep}`,
  ]
    .filter(Boolean)
    .join(" - ");
}

interface Customers {
  list: () => readonly KanbanCustomer[];
  reload: () => Promise<void>;
}

function createCustomers(serverId: string): Customers {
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
            revision: customer.revision,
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
  return { list: customers, reload: load };
}

async function fillAddress(
  serverId: string,
  customer: KanbanCustomer,
  reload: () => Promise<void>,
): Promise<KanbanAddressResult> {
  const cnpj = cnpjDigits(customer.taxId);
  if (cnpj === null) return "notFound";
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    if (response.status === 404 || response.status === 400) return "notFound";
    if (!response.ok) return "failed";
    const company: BrasilApiCompany = await response.json();
    const address = companyAddress(company);
    if (address === "") return "notFound";
    await desktopCrmHost(serverId).apply({
      kind: "customer-update",
      customerId: customer.id,
      patch: { address },
      baseRevision: customer.revision,
    });
    await reload();
    return "done";
  } catch {
    return "failed";
  }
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
        customers={customers.list()}
        onFillAddress={(customer) => fillAddress(props.serverId, customer, customers.reload)}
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
