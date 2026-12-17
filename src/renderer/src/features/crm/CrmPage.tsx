import { CRM_CAPABILITY } from "@openbot/contracts/team-protocol/crm-v1";
import { KANBAN_CAPABILITY } from "@openbot/contracts/team-protocol/kanban-v1";
import { Show } from "solid-js";
import { useAgents } from "../agents/agents-context";
import { KanbanScreen } from "../kanban/KanbanPage";
import { createKanbanData } from "../kanban/kanban-data";
import { serverCanAdminister } from "../servers/server-capabilities";
import { useServers } from "../servers/servers-context";
import { useUsage } from "../usage/usage-context";
import { CrmScreen } from "./CrmScreen";
import { desktopCrmHost } from "./crm-port";

export function CrmPage(props: { serverId: string }) {
  const { servers } = useServers();
  const usage = useUsage();
  const allowed = () =>
    usage.crmEnabled() === true &&
    serverCanAdminister(
      servers().find((server) => server.id === props.serverId),
      CRM_CAPABILITY,
    );
  const kanbanAllowed = () =>
    serverCanAdminister(
      servers().find((server) => server.id === props.serverId),
      KANBAN_CAPABILITY,
    );
  return (
    <Show when={allowed() ? props.serverId : null} keyed>
      {(serverId) => <CrmWithKanban serverId={serverId} kanbanAllowed={kanbanAllowed()} />}
    </Show>
  );
}

function CrmWithKanban(props: { serverId: string; kanbanAllowed: boolean }) {
  const { agentList } = useAgents();
  const usage = useUsage();
  const data = props.kanbanAllowed ? createKanbanData(props.serverId) : undefined;
  const serverId = props.serverId;
  return (
    <CrmScreen
      serverId={serverId}
      host={desktopCrmHost(serverId)}
      agents={agentList()}
      connectors={{
        requested: () => usage.crmConnectorsRequest() === serverId,
        taken: usage.takeCrmConnectorsRequest,
      }}
      kanban={data === undefined ? undefined : () => <KanbanScreen data={data} agents={agentList()} />}
      kanbanBoards={data?.boardsOf}
    />
  );
}
