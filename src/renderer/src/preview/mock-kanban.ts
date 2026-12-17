import type { Kanban, KanbanChange, KanbanSnapshot, OpenBotDesktopApi } from "@openbot/contracts/ipc";

export interface MockKanbanSeed {
  kanbans?: Kanban[];
}

export function mockKanban(seed: MockKanbanSeed): OpenBotDesktopApi["kanban"] {
  let kanbans: Kanban[] = structuredClone(seed.kanbans ?? []);
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}-${++counter}`;
  const now = () => new Date().toISOString();
  const findBoard = (predicate: (board: Kanban) => boolean) => {
    const board = kanbans.find(predicate);
    if (!board) throw new Error("This Kanban item no longer exists.");
    return board;
  };
  const move = <T>(list: T[], item: T, index: number) => {
    const rest = list.filter((entry) => entry !== item);
    rest.splice(Math.min(index, rest.length), 0, item);
    return rest;
  };

  function apply(change: KanbanChange): string | null {
    switch (change.kind) {
      case "kanban-create": {
        const id = nextId("kanban");
        kanbans.push({
          id,
          name: change.name,
          description: change.description ?? "",
          agentId: null,
          currency: change.currency ?? "BRL",
          phases: change.phases.map((name) => ({ id: nextId("phase"), name, tone: "gray" })),
          tags: [],
          cards: [],
          createdAt: now(),
        });
        return id;
      }
      case "kanban-update": {
        const board = findBoard((item) => item.id === change.kanbanId);
        if (change.name !== undefined) board.name = change.name;
        if (change.description !== undefined) board.description = change.description;
        if (change.agentId !== undefined) board.agentId = change.agentId;
        if (change.currency !== undefined) {
          board.currency = change.currency;
          for (const card of board.cards) card.currency = change.currency;
        }
        return board.id;
      }
      case "kanban-move": {
        const board = findBoard((item) => item.id === change.kanbanId);
        kanbans = move(kanbans, board, change.index);
        return board.id;
      }
      case "kanban-delete":
        kanbans = kanbans.filter((item) => item.id !== change.kanbanId);
        return null;
      case "phase-create": {
        const board = findBoard((item) => item.id === change.kanbanId);
        const id = nextId("phase");
        board.phases.push({ id, name: change.name, tone: change.tone ?? "gray" });
        return id;
      }
      case "phase-update": {
        const board = findBoard((item) => item.phases.some((phase) => phase.id === change.phaseId));
        const phase = board.phases.find((item) => item.id === change.phaseId);
        if (phase && change.name !== undefined) phase.name = change.name;
        if (phase && change.tone !== undefined) phase.tone = change.tone;
        return change.phaseId;
      }
      case "phase-move": {
        const board = findBoard((item) => item.phases.some((phase) => phase.id === change.phaseId));
        const phase = board.phases.find((item) => item.id === change.phaseId);
        if (phase) board.phases = move(board.phases, phase, change.index);
        return change.phaseId;
      }
      case "phase-delete": {
        const board = findBoard((item) => item.phases.some((phase) => phase.id === change.phaseId));
        for (const card of board.cards)
          if (card.phaseId === change.phaseId && change.moveCardsTo !== undefined) card.phaseId = change.moveCardsTo;
        board.phases = board.phases.filter((phase) => phase.id !== change.phaseId);
        return null;
      }
      case "tag-create": {
        const board = findBoard((item) => item.id === change.kanbanId);
        const id = nextId("tag");
        board.tags.push({ id, name: change.name, tone: change.tone ?? "blue" });
        return id;
      }
      case "tag-update": {
        const board = findBoard((item) => item.tags.some((tag) => tag.id === change.tagId));
        const tag = board.tags.find((item) => item.id === change.tagId);
        if (tag && change.name !== undefined) tag.name = change.name;
        if (tag && change.tone !== undefined) tag.tone = change.tone;
        return change.tagId;
      }
      case "tag-delete": {
        const board = findBoard((item) => item.tags.some((tag) => tag.id === change.tagId));
        board.tags = board.tags.filter((tag) => tag.id !== change.tagId);
        for (const card of board.cards) card.tagIds = card.tagIds.filter((id) => id !== change.tagId);
        return null;
      }
      case "card-create": {
        const board = findBoard((item) => item.phases.some((phase) => phase.id === change.phaseId));
        const id = nextId("card");
        board.cards.push({
          id,
          phaseId: change.phaseId,
          title: change.title,
          notes: change.notes ?? "",
          tagIds: change.tagIds ?? [],
          number: change.number ?? "",
          currency: "BRL",
          customerId: change.customerId ?? null,
          customerName: change.customerName ?? "",
          valueMinor: change.valueMinor ?? null,
          startsOn: change.startsOn ?? null,
          closesOn: change.closesOn ?? null,
          steps: (change.steps ?? []).map((step, index) => ({
            id: `step-${index}`,
            dueAt: null,
            agentId: null,
            ...step,
          })),
          links: (change.links ?? []).map((link, index) => ({ id: `link-${index}`, ...link })),
          createdAt: now(),
          updatedAt: now(),
        });
        return id;
      }
      case "card-update": {
        const board = findBoard((item) => item.cards.some((card) => card.id === change.cardId));
        const card = board.cards.find((item) => item.id === change.cardId);
        if (card && change.title !== undefined) card.title = change.title;
        if (card && change.notes !== undefined) card.notes = change.notes;
        if (card && change.tagIds !== undefined) card.tagIds = change.tagIds;
        if (card && change.number !== undefined) card.number = change.number;
        if (card && change.customerId !== undefined) card.customerId = change.customerId;
        if (card && change.customerName !== undefined) card.customerName = change.customerName;
        if (card && change.valueMinor !== undefined) card.valueMinor = change.valueMinor;
        if (card && change.startsOn !== undefined) card.startsOn = change.startsOn;
        if (card && change.closesOn !== undefined) card.closesOn = change.closesOn;
        if (card && change.steps !== undefined)
          card.steps = change.steps.map((step, index) => ({
            id: `step-${index}`,
            dueAt: null,
            agentId: null,
            ...step,
          }));
        if (card && change.links !== undefined)
          card.links = change.links.map((link, index) => ({ id: `link-${index}`, ...link }));
        if (card) card.updatedAt = now();
        return change.cardId;
      }
      case "card-move": {
        const board = findBoard((item) => item.cards.some((card) => card.id === change.cardId));
        const card = board.cards.find((item) => item.id === change.cardId);
        if (!card) return change.cardId;
        card.phaseId = change.phaseId;
        const inPhase = board.cards.filter((item) => item.phaseId === change.phaseId);
        const placed = move(inPhase, card, change.index);
        const others = board.cards.filter((item) => item.phaseId !== change.phaseId);
        board.cards = [...others, ...placed];
        return change.cardId;
      }
      case "card-delete": {
        const board = findBoard((item) => item.cards.some((card) => card.id === change.cardId));
        board.cards = board.cards.filter((card) => card.id !== change.cardId);
        return null;
      }
    }
  }

  return {
    snapshot: async (): Promise<KanbanSnapshot> => structuredClone({ kanbans }),
    apply: async (change) => ({ id: apply(change) }),
  };
}
