import { KANBAN_CAPABILITY } from "@openbot/contracts/team-protocol/kanban-v1";
import { KanbanView } from "@openbot/ui/features/kanban/KanbanView";
import type { KanbanAgent, KanbanCnpjLookup } from "@openbot/ui/features/kanban/kanban-model";
import { Show } from "solid-js";
import { appPort } from "../../app-port";
import { useAgents } from "../agents/agents-context";
import { serverCanAdminister } from "../servers/server-capabilities";
import { useServers } from "../servers/servers-context";
import { createKanbanData, type KanbanData } from "./kanban-data";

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

export function KanbanScreen(props: { data: KanbanData; agents: readonly KanbanAgent[] }) {
  return (
    <div class="kanban-embedded">
      <KanbanView
        data={props.data.kanban.data()}
        agents={props.agents}
        customers={props.data.customers()}
        tags={props.data.tags()}
        onCreateTag={props.data.createTag}
        onLookupCnpj={lookupCnpj}
        onSaveCustomer={props.data.saveCustomer}
        apply={props.data.kanban.apply}
        openUrl={(url) => void appPort().openUrl(url)}
      />
    </div>
  );
}

function KanbanStandalone(props: { serverId: string }) {
  const { agentList } = useAgents();
  const data = createKanbanData(props.serverId);
  return (
    <div class="kanban-window-page">
      <KanbanScreen data={data} agents={agentList()} />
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
      {(serverId) => <KanbanStandalone serverId={serverId} />}
    </Show>
  );
}
