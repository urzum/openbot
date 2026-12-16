import { KANBAN_CAPABILITY } from "@openbot/contracts/team-protocol/kanban-v1";
import { KanbanView } from "@openbot/ui/features/kanban/KanbanView";
import { Show } from "solid-js";
import { useAgents } from "../agents/agents-context";
import { serverCanAdminister } from "../servers/server-capabilities";
import { useServers } from "../servers/servers-context";
import { createKanbanController } from "./kanban-controller";
import { desktopKanbanHost } from "./kanban-port";

function KanbanScreen(props: { serverId: string }) {
  const { agentList } = useAgents();
  const kanban = createKanbanController(desktopKanbanHost(props.serverId));
  return (
    <div class="kanban-window-page">
      <KanbanView data={kanban.data()} agents={agentList()} apply={kanban.apply} />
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
      {(serverId) => <KanbanScreen serverId={serverId} />}
    </Show>
  );
}
