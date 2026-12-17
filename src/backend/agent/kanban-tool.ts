import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  isKanbanChange,
  KANBAN_LIMITS,
  KANBAN_LINK_KINDS,
  type Kanban,
  type KanbanCard,
  type KanbanChange,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { z } from "zod";
import type { KanbanHandle } from "../urzum/kanban";
import type { KanbanError } from "../urzum/kanban-handle";
import { openBotToolFailure, openBotToolResult } from "./routine-tools";
import { ToolOperationFailed, toolStep } from "./tool-operation";

const id = z.string().min(1).max(INPUT_LIMITS.identifier);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, "Use YYYY-MM-DD.");
const dueAt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u, "Use YYYY-MM-DDTHH:MM.");
const value = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/u, "Use decimal text such as 129.00.");
const phase = z.string().trim().min(1).max(KANBAN_LIMITS.name).describe("phase id or exact phase name");
const steps = z
  .array(
    z.strictObject({
      text: z.string().trim().min(1).max(KANBAN_LIMITS.stepText),
      done: z.boolean().optional(),
      dueAt: dueAt.nullable().optional().describe("when the step is due, local time"),
      agentId: id.nullable().optional().describe("agent that does the step, null for the person"),
    }),
  )
  .max(KANBAN_LIMITS.steps);
const links = z
  .array(
    z.strictObject({
      kind: z.enum(KANBAN_LINK_KINDS),
      title: z.string().max(KANBAN_LIMITS.name),
      url: z.string().min(1).max(KANBAN_LIMITS.url),
    }),
  )
  .max(KANBAN_LIMITS.links);
const tagIds = z.array(id).max(KANBAN_LIMITS.cardTags).describe("CRM tag ids");

const findSchema = z.strictObject({
  boardId: id.optional(),
  phase: phase.optional(),
  customerId: id.optional().describe("CRM customer id"),
  query: z.string().trim().min(1).max(200).optional().describe("text in the title, number, notes or customer name"),
  limit: z.number().int().min(1).max(100).optional(),
});
const cardSchema = z.strictObject({ cardId: id });
const createSchema = z.strictObject({
  boardId: id,
  phase,
  title: z.string().trim().min(1).max(KANBAN_LIMITS.name),
  notes: z.string().max(KANBAN_LIMITS.notes).optional(),
  number: z.string().max(KANBAN_LIMITS.number).optional(),
  customerId: id.optional().describe("CRM customer id; the customer data stays in the CRM"),
  customerName: z.string().max(KANBAN_LIMITS.name).optional(),
  value: value.optional().describe("proposal value in the board currency"),
  startsOn: day.optional(),
  closesOn: day.optional(),
  tagIds: tagIds.optional(),
  steps: steps.optional(),
  links: links.optional(),
});
const updateSchema = z.strictObject({
  cardId: id,
  title: z.string().trim().min(1).max(KANBAN_LIMITS.name).optional(),
  notes: z.string().max(KANBAN_LIMITS.notes).optional(),
  number: z.string().max(KANBAN_LIMITS.number).optional(),
  customerId: id.nullable().optional(),
  customerName: z.string().max(KANBAN_LIMITS.name).optional(),
  value: value.nullable().optional().describe("null clears the value"),
  startsOn: day.nullable().optional(),
  closesOn: day.nullable().optional(),
  tagIds: tagIds.optional().describe("replaces all tags of the card"),
  steps: steps.optional().describe("replaces all steps of the card"),
  links: links.optional().describe("replaces all links of the card"),
});
const moveSchema = z.strictObject({
  cardId: id,
  phase,
  position: z.number().int().min(0).max(KANBAN_LIMITS.position).optional().describe("0 is the top; default is the end"),
});
const stepSchema = z.strictObject({
  cardId: id,
  step: z.string().trim().min(1).max(KANBAN_LIMITS.stepText).describe("step id or exact step text"),
  done: z.boolean().optional().describe("default true"),
});

export const KANBAN_TOOL_DEFINITIONS = [
  {
    name: "kanban_find",
    description:
      "Read the Kanban boards. Without filters it lists the boards with their phases, card counts and totals. With boardId, phase, customerId or query it also lists the matching cards. Says which boards this agent can change.",
    shape: findSchema.shape,
  },
  {
    name: "kanban_card",
    description: "Read one Kanban card: phase, customer, value, dates, tags, notes, steps with their ids, and links.",
    shape: cardSchema.shape,
  },
  {
    name: "kanban_card_create",
    description:
      "Create a card in a phase of a board. Only the agent set for the board can do it. Use a CRM customer id for the customer.",
    shape: createSchema.shape,
  },
  {
    name: "kanban_card_update",
    description:
      "Change fields of a card. Only the agent set for the board can do it. A list field (tagIds, steps, links) replaces the whole list.",
    shape: updateSchema.shape,
  },
  {
    name: "kanban_card_move",
    description: "Move a card to a phase of its board, at a position. Only the agent set for the board can do it.",
    shape: moveSchema.shape,
  },
  {
    name: "kanban_step_done",
    description: "Mark one step of a card as done, or as not done. Only the agent set for the board can do it.",
    shape: stepSchema.shape,
  },
] as const;

export const KANBAN_TOOL_NAMES: ReadonlySet<string> = new Set(KANBAN_TOOL_DEFINITIONS.map((tool) => tool.name));

class KanbanToolRefusal extends Error {}

function refuse(message: string): never {
  throw new KanbanToolRefusal(message);
}

function money(minor: number | null): string | null {
  return minor === null ? null : (minor / 100).toFixed(2);
}

function minorOf(text: string): number {
  return Math.round(Number(text) * 100);
}

function phaseName(board: Kanban, phaseId: string): string {
  return board.phases.find((item) => item.id === phaseId)?.name ?? phaseId;
}

function cardSummary(board: Kanban, card: KanbanCard) {
  return {
    id: card.id,
    boardId: board.id,
    board: board.name,
    phase: phaseName(board, card.phaseId),
    number: card.number,
    title: card.title,
    customerId: card.customerId,
    customerName: card.customerName,
    value: money(card.valueMinor),
    currency: board.currency,
    closesOn: card.closesOn,
    tagIds: card.tagIds,
    steps: `${card.steps.filter((step) => step.done).length}/${card.steps.length} done`,
  };
}

function findBoard(boards: readonly Kanban[], boardId: string): Kanban {
  return boards.find((item) => item.id === boardId) ?? refuse("That Kanban board does not exist. Use kanban_find.");
}

function findCard(boards: readonly Kanban[], cardId: string): { board: Kanban; card: KanbanCard } {
  for (const board of boards) {
    const card = board.cards.find((item) => item.id === cardId);
    if (card) return { board, card };
  }
  return refuse("That Kanban card does not exist. Use kanban_find.");
}

function findPhase(board: Kanban, name: string): string {
  const exact = board.phases.find((item) => item.id === name);
  if (exact) return exact.id;
  const named = board.phases.filter((item) => item.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (named.length === 1 && named[0]) return named[0].id;
  return refuse(
    `Phase "${name}" is not on board "${board.name}". Phases: ${board.phases.map((item) => item.name).join(", ")}.`,
  );
}

function mayChange(board: Kanban, agentId: string): void {
  if (board.agentId !== agentId)
    refuse(
      `Only the agent set for the board "${board.name}" can change it. The person sets it in the board settings, field Agent. You can read the board.`,
    );
}

function submit(change: KanbanChange): KanbanChange {
  if (!isKanbanChange(change)) refuse("The Kanban refused that change. Check the fields and limits.");
  return change;
}

function editOf(input: {
  number?: string | undefined;
  customerId?: string | null | undefined;
  customerName?: string | undefined;
  value?: string | null | undefined;
  startsOn?: string | null | undefined;
  closesOn?: string | null | undefined;
  steps?: z.infer<typeof steps> | undefined;
  links?: z.infer<typeof links> | undefined;
}) {
  return {
    ...(input.number === undefined ? {} : { number: input.number }),
    ...(input.customerId === undefined ? {} : { customerId: input.customerId }),
    ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    ...(input.value === undefined ? {} : { valueMinor: input.value === null ? null : minorOf(input.value) }),
    ...(input.startsOn === undefined ? {} : { startsOn: input.startsOn }),
    ...(input.closesOn === undefined ? {} : { closesOn: input.closesOn }),
    ...(input.steps === undefined
      ? {}
      : {
          steps: input.steps.map((step) => ({
            text: step.text,
            done: step.done ?? false,
            ...(step.dueAt === undefined ? {} : { dueAt: step.dueAt }),
            ...(step.agentId === undefined ? {} : { agentId: step.agentId }),
          })),
        }),
    ...(input.links === undefined ? {} : { links: input.links }),
  };
}

export const handleKanbanTool = Effect.fn("KanbanTools.handle")(function* (
  tool: string,
  args: unknown,
  kanban: KanbanHandle | null,
  agentId: string,
  redact: (text: string) => string,
) {
  if (!KANBAN_TOOL_NAMES.has(tool)) return null;
  if (!kanban) return yield* new ToolOperationFailed({ cause: new Error("The Kanban is unavailable.") });

  const operation = Effect.gen(function* () {
    const boards = (yield* kanban.snapshot()).kanbans;
    if (tool === "kanban_find") {
      const input = yield* toolStep(() => findSchema.parse(args ?? {}));
      const limit = input.limit ?? 50;
      const filtered =
        input.boardId !== undefined ||
        input.phase !== undefined ||
        input.customerId !== undefined ||
        input.query !== undefined;
      const scope =
        input.boardId === undefined ? boards : [yield* toolStep(() => findBoard(boards, input.boardId ?? ""))];
      const needle = input.query?.toLowerCase();
      const cards: ReturnType<typeof cardSummary>[] = [];
      if (filtered)
        for (const board of scope) {
          const phaseId = input.phase === undefined ? null : yield* toolStep(() => findPhase(board, input.phase ?? ""));
          for (const card of board.cards) {
            if (phaseId !== null && card.phaseId !== phaseId) continue;
            if (input.customerId !== undefined && card.customerId !== input.customerId) continue;
            if (
              needle !== undefined &&
              ![card.title, card.number, card.notes, card.customerName].some((text) =>
                text.toLowerCase().includes(needle),
              )
            )
              continue;
            cards.push(cardSummary(board, card));
          }
        }
      return openBotToolResult({
        boards: scope.map((board) => ({
          id: board.id,
          name: board.name,
          description: board.description,
          currency: board.currency,
          canChange: board.agentId === agentId,
          phases: board.phases.map((item) => {
            const inPhase = board.cards.filter((card) => card.phaseId === item.id);
            return {
              id: item.id,
              name: item.name,
              cards: inPhase.length,
              total: money(inPhase.reduce((sum, card) => sum + (card.valueMinor ?? 0), 0)),
            };
          }),
        })),
        ...(filtered ? { cards: cards.slice(0, limit), matching: cards.length } : {}),
      });
    }
    if (tool === "kanban_card") {
      const input = yield* toolStep(() => cardSchema.parse(args));
      const { board, card } = yield* toolStep(() => findCard(boards, input.cardId));
      return openBotToolResult({
        ...cardSummary(board, card),
        canChange: board.agentId === agentId,
        notes: card.notes,
        startsOn: card.startsOn,
        steps: card.steps,
        links: card.links,
      });
    }
    if (tool === "kanban_card_create") {
      const input = yield* toolStep(() => createSchema.parse(args));
      const board = yield* toolStep(() => findBoard(boards, input.boardId));
      yield* toolStep(() => mayChange(board, agentId));
      const phaseId = yield* toolStep(() => findPhase(board, input.phase));
      const change = yield* toolStep(() =>
        submit({
          kind: "card-create",
          phaseId,
          title: input.title,
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.tagIds === undefined ? {} : { tagIds: input.tagIds }),
          ...editOf(input),
        }),
      );
      const result = yield* kanban.apply(change);
      return openBotToolResult({ created: true, cardId: result.id });
    }
    if (tool === "kanban_card_update") {
      const input = yield* toolStep(() => updateSchema.parse(args));
      const { board } = yield* toolStep(() => findCard(boards, input.cardId));
      yield* toolStep(() => mayChange(board, agentId));
      const change = yield* toolStep(() =>
        submit({
          kind: "card-update",
          cardId: input.cardId,
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.tagIds === undefined ? {} : { tagIds: input.tagIds }),
          ...editOf(input),
        }),
      );
      yield* kanban.apply(change);
      return openBotToolResult({ updated: true, cardId: input.cardId });
    }
    if (tool === "kanban_card_move") {
      const input = yield* toolStep(() => moveSchema.parse(args));
      const { board, card } = yield* toolStep(() => findCard(boards, input.cardId));
      yield* toolStep(() => mayChange(board, agentId));
      const phaseId = yield* toolStep(() => findPhase(board, input.phase));
      const index =
        input.position ?? board.cards.filter((item) => item.phaseId === phaseId && item.id !== card.id).length;
      const change = yield* toolStep(() => submit({ kind: "card-move", cardId: card.id, phaseId, index }));
      yield* kanban.apply(change);
      return openBotToolResult({ moved: true, cardId: card.id, phase: phaseName(board, phaseId) });
    }
    const input = yield* toolStep(() => stepSchema.parse(args));
    const { board, card } = yield* toolStep(() => findCard(boards, input.cardId));
    yield* toolStep(() => mayChange(board, agentId));
    const target =
      card.steps.find((step) => step.id === input.step) ??
      card.steps.find((step) => step.text === input.step) ??
      (yield* toolStep(() => refuse(`That card has no step "${input.step}". Read it with kanban_card.`)));
    const done = input.done ?? true;
    const change = yield* toolStep(() =>
      submit({
        kind: "card-update",
        cardId: card.id,
        steps: card.steps.map((step) => ({
          text: step.text,
          done: step.id === target.id ? done : step.done,
          dueAt: step.dueAt,
          agentId: step.agentId,
        })),
      }),
    );
    yield* kanban.apply(change);
    return openBotToolResult({ cardId: card.id, step: target.text, done });
  });

  return yield* operation.pipe(
    Effect.catchTag("KanbanError", (failure: KanbanError) =>
      Effect.succeed(openBotToolFailure(redact(failure.message))),
    ),
    Effect.catchTag("ToolOperationFailed", (failure) =>
      failure.cause instanceof KanbanToolRefusal
        ? Effect.succeed(openBotToolFailure(redact(failure.cause.message)))
        : Effect.fail(failure),
    ),
  );
});
