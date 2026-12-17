import { KANBAN_LIMITS, KANBAN_LINK_KINDS, KANBAN_TONES } from "../ipc-kanban";
import {
  type AdminDecoder,
  adminRoute,
  boolean,
  count,
  empty,
  fields,
  identifier,
  list,
  nullable,
  type OptionalRouteCodec,
  oneOf,
  string,
  variant,
} from "./admin-wire";

export const KANBAN_CAPABILITY = "urzum-kanban-v1";

export const KANBAN_ROUTES = {
  snapshot: "/v1/kanban/snapshot",
  apply: "/v1/kanban/apply",
} as const;

const name = string(KANBAN_LIMITS.name);
const description = string(KANBAN_LIMITS.description);
const notes = string(KANBAN_LIMITS.notes);
const timestamp = string(64);
const tone = oneOf(...KANBAN_TONES);
const ids = (maximum: number) => list(identifier, maximum);
const day = string(10);
const stepText = string(KANBAN_LIMITS.stepText);
const url = string(KANBAN_LIMITS.url);
const linkKind = oneOf(...KANBAN_LINK_KINDS);
const dueAt = string(16);
const stepInput = fields({ text: stepText, done: boolean }, { dueAt: nullable(dueAt), agentId: nullable(identifier) });
const linkInput = fields({ kind: linkKind, title: name, url });
const currency = string(3);
const cardEdit = {
  number: string(KANBAN_LIMITS.number),
  currency,
  customerId: nullable(identifier),
  customerName: name,
  valueMinor: nullable(count),
  startsOn: nullable(day),
  closesOn: nullable(day),
  steps: list(stepInput, KANBAN_LIMITS.steps),
  links: list(linkInput, KANBAN_LIMITS.links),
};

const change = variant({
  "kanban-create": fields(
    { kind: oneOf("kanban-create"), name, phases: list(name, KANBAN_LIMITS.initialPhases) },
    { description, currency },
  ),
  "kanban-update": fields(
    { kind: oneOf("kanban-update"), kanbanId: identifier },
    { name, description, agentId: nullable(identifier), currency },
  ),
  "kanban-move": fields({ kind: oneOf("kanban-move"), kanbanId: identifier, index: count }),
  "kanban-delete": fields({ kind: oneOf("kanban-delete"), kanbanId: identifier }),
  "phase-create": fields({ kind: oneOf("phase-create"), kanbanId: identifier, name }, { tone }),
  "phase-update": fields({ kind: oneOf("phase-update"), phaseId: identifier }, { name, tone }),
  "phase-move": fields({ kind: oneOf("phase-move"), phaseId: identifier, index: count }),
  "phase-delete": fields({ kind: oneOf("phase-delete"), phaseId: identifier }, { moveCardsTo: identifier }),
  "tag-create": fields({ kind: oneOf("tag-create"), kanbanId: identifier, name }, { tone }),
  "tag-update": fields({ kind: oneOf("tag-update"), tagId: identifier }, { name, tone }),
  "tag-delete": fields({ kind: oneOf("tag-delete"), tagId: identifier }),
  "card-create": fields(
    { kind: oneOf("card-create"), phaseId: identifier, title: name },
    { notes, tagIds: ids(KANBAN_LIMITS.cardTags), ...cardEdit },
  ),
  "card-update": fields(
    { kind: oneOf("card-update"), cardId: identifier },
    { title: name, notes, tagIds: ids(KANBAN_LIMITS.cardTags), ...cardEdit },
  ),
  "card-move": fields({ kind: oneOf("card-move"), cardId: identifier, phaseId: identifier, index: count }),
  "card-delete": fields({ kind: oneOf("card-delete"), cardId: identifier }),
});

const named: AdminDecoder = fields({ id: identifier, name, tone });
const card = fields({
  id: identifier,
  phaseId: identifier,
  title: name,
  notes,
  tagIds: ids(KANBAN_LIMITS.cardTags),
  number: string(KANBAN_LIMITS.number),
  currency,
  customerId: nullable(identifier),
  customerName: name,
  valueMinor: nullable(count),
  startsOn: nullable(day),
  closesOn: nullable(day),
  steps: list(
    fields({
      id: identifier,
      text: stepText,
      done: boolean,
      dueAt: nullable(dueAt),
      agentId: nullable(identifier),
    }),
    KANBAN_LIMITS.steps,
  ),
  links: list(fields({ id: identifier, kind: linkKind, title: name, url }), KANBAN_LIMITS.links),
  createdAt: timestamp,
  updatedAt: timestamp,
});
const board = fields({
  id: identifier,
  name,
  description,
  agentId: nullable(identifier),
  currency,
  phases: list(named, KANBAN_LIMITS.phases),
  tags: list(named, KANBAN_LIMITS.tags),
  cards: list(card, KANBAN_LIMITS.cards),
  createdAt: timestamp,
});
const snapshot = fields({ kanbans: list(board, KANBAN_LIMITS.kanbans) });
const applyResult = fields({ id: nullable(identifier) });

export const KANBAN_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [KANBAN_ROUTES.snapshot, adminRoute(empty, snapshot)],
  [KANBAN_ROUTES.apply, adminRoute(change, applyResult)],
]);
