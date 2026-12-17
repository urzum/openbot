import { KANBAN_CAPABILITY } from "@openbot/contracts/team-protocol/kanban-v1";
import { toast } from "@openbot/ui";
import { KanbanView } from "@openbot/ui/features/kanban/KanbanView";
import type { KanbanCnpjLookup, KanbanCustomer, KanbanCustomerDraft } from "@openbot/ui/features/kanban/kanban-model";
import { useText } from "@openbot/ui/text";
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
  razao_social?: unknown;
  nome_fantasia?: unknown;
  ddd_telefone_1?: unknown;
  email?: unknown;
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

function companyPhone(value: unknown): string {
  const digits = part(value).replace(/\D/g, "");
  if (digits.length < 10) return digits;
  const area = digits.slice(0, 2);
  const rest = digits.slice(2);
  return `(${area}) ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
}

async function lookupCnpj(cnpj: string): Promise<KanbanCnpjLookup> {
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    if (response.status === 404 || response.status === 400) return { status: "notFound" };
    if (!response.ok) return { status: "failed" };
    const company: BrasilApiCompany = await response.json();
    return {
      status: "ok",
      company: {
        name: part(company.nome_fantasia) || part(company.razao_social),
        address: companyAddress(company),
        phone: companyPhone(company.ddd_telefone_1),
        email: part(company.email).toLowerCase(),
      },
    };
  } catch {
    return { status: "failed" };
  }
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
            ownerAgentId: customer.ownerAgentId,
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

export function KanbanScreen(props: { serverId: string }) {
  const { agentList } = useAgents();
  const kanban = createKanbanController(desktopKanbanHost(props.serverId));
  const customers = createCustomers(props.serverId);
  const { t, errorMessage } = useText();
  const saveCustomer = async (draft: KanbanCustomerDraft): Promise<string | null> => {
    const crm = desktopCrmHost(props.serverId);
    const text = {
      contactName: draft.contactName.trim(),
      contactEmail: draft.contactEmail.trim(),
      phone: draft.phone.trim(),
      taxId: draft.taxId.trim(),
      address: draft.address.trim(),
    };
    try {
      if (draft.id === null) {
        const created = await crm.apply({
          kind: "customer-create",
          customer: {
            name: draft.name.trim(),
            currency: "BRL",
            ...text,
            ...(draft.ownerAgentId === "" ? {} : { ownerAgentId: draft.ownerAgentId }),
          },
        });
        await customers.reload();
        return created.ok ? created.id : null;
      }
      const updated = await crm.apply({
        kind: "customer-update",
        customerId: draft.id,
        patch: {
          name: draft.name.trim(),
          ...text,
          ownerAgentId: draft.ownerAgentId === "" ? null : draft.ownerAgentId,
        },
        baseRevision: draft.revision,
      });
      await customers.reload();
      if (!updated.ok) {
        toast.error(t("kanban.customer.conflict"));
        return null;
      }
      return draft.id;
    } catch (error) {
      toast.error(errorMessage(error, t("kanban.customer.failed")));
      return null;
    }
  };
  return (
    <div class="kanban-embedded">
      <KanbanView
        data={kanban.data()}
        agents={agentList()}
        customers={customers.list()}
        onLookupCnpj={lookupCnpj}
        onSaveCustomer={saveCustomer}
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
