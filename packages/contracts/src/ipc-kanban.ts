import { integerInRange, isBoundedString, isIdentifier } from "./ipc-bounded-values";
import { type DynamicRecord, isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const KANBAN_LIMITS = {
  kanbans: 100,
  phases: 30,
  tags: 100,
  cards: 5_000,
  cardTags: 30,
  steps: 50,
  links: 50,
  stepText: 500,
  url: 2_000,
  valueMinor: 100_000_000_000,
  number: 40,
  name: 120,
  description: 1_000,
  notes: 8_000,
  initialPhases: 12,
  position: 10_000,
} as const;

export const KANBAN_TONES = ["gray", "blue", "green", "yellow", "orange", "red", "purple", "pink"] as const;
export type KanbanTone = (typeof KANBAN_TONES)[number];

export interface KanbanPhase {
  id: string;
  name: string;
  tone: KanbanTone;
}

export interface KanbanTag {
  id: string;
  name: string;
  tone: KanbanTone;
}

export const KANBAN_LINK_KINDS = ["agenda", "conversation", "document", "other"] as const;
export type KanbanLinkKind = (typeof KANBAN_LINK_KINDS)[number];

export interface KanbanStep {
  id: string;
  text: string;
  done: boolean;
  dueAt: string | null;
  agentId: string | null;
}

export interface KanbanLink {
  id: string;
  kind: KanbanLinkKind;
  title: string;
  url: string;
}

export interface KanbanCardDetails {
  number: string;
  currency: string;
  customerId: string | null;
  customerName: string;
  valueMinor: number | null;
  startsOn: string | null;
  closesOn: string | null;
  steps: KanbanStep[];
  links: KanbanLink[];
}

export interface KanbanCard extends KanbanCardDetails {
  id: string;
  phaseId: string;
  title: string;
  notes: string;
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Kanban {
  id: string;
  name: string;
  description: string;
  agentId: string | null;
  currency: string;
  phases: KanbanPhase[];
  tags: KanbanTag[];
  cards: KanbanCard[];
  createdAt: string;
}

export interface KanbanSnapshot {
  kanbans: Kanban[];
}

export interface KanbanStepInput {
  text: string;
  done: boolean;
  dueAt?: string | null;
  agentId?: string | null;
}

export interface KanbanLinkInput {
  kind: KanbanLinkKind;
  title: string;
  url: string;
}

export interface KanbanCardEdit {
  number?: string;
  currency?: string;
  customerId?: string | null;
  customerName?: string;
  valueMinor?: number | null;
  startsOn?: string | null;
  closesOn?: string | null;
  steps?: KanbanStepInput[];
  links?: KanbanLinkInput[];
}

export type KanbanChange =
  | { kind: "kanban-create"; name: string; description?: string; currency?: string; phases: string[] }
  | {
      kind: "kanban-update";
      kanbanId: string;
      name?: string;
      description?: string;
      agentId?: string | null;
      currency?: string;
    }
  | { kind: "kanban-move"; kanbanId: string; index: number }
  | { kind: "kanban-delete"; kanbanId: string }
  | { kind: "phase-create"; kanbanId: string; name: string; tone?: KanbanTone }
  | { kind: "phase-update"; phaseId: string; name?: string; tone?: KanbanTone }
  | { kind: "phase-move"; phaseId: string; index: number }
  | { kind: "phase-delete"; phaseId: string; moveCardsTo?: string }
  | { kind: "tag-create"; kanbanId: string; name: string; tone?: KanbanTone }
  | { kind: "tag-update"; tagId: string; name?: string; tone?: KanbanTone }
  | { kind: "tag-delete"; tagId: string }
  | ({ kind: "card-create"; phaseId: string; title: string; notes?: string; tagIds?: string[] } & KanbanCardEdit)
  | ({ kind: "card-update"; cardId: string; title?: string; notes?: string; tagIds?: string[] } & KanbanCardEdit)
  | { kind: "card-move"; cardId: string; phaseId: string; index: number }
  | { kind: "card-delete"; cardId: string };

export interface KanbanApplyResult {
  id: string | null;
}

function hasOnly(value: DynamicRecord, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isTone(value: unknown): value is KanbanTone {
  return isOneOf(KANBAN_TONES, value);
}

function isName(value: unknown): value is string {
  return isBoundedString(value, KANBAN_LIMITS.name) && value.trim().length > 0;
}

function isOptional(value: unknown, test: (item: unknown) => boolean): boolean {
  return value === undefined || test(value);
}

function isIdList(value: unknown, maximum: number): value is string[] {
  return Array.isArray(value) && value.length <= maximum && value.every(isIdentifier);
}

function isPosition(value: unknown): value is number {
  return integerInRange(value, 0, KANBAN_LIMITS.position);
}

const CARD_EDIT_KEYS = [
  "number",
  "currency",
  "customerId",
  "customerName",
  "valueMinor",
  "startsOn",
  "closesOn",
  "steps",
  "links",
] as const;

function isNullable(value: unknown, test: (item: unknown) => boolean): boolean {
  return value === undefined || value === null || test(value);
}

function isDay(value: unknown): boolean {
  if (!isString(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isStepText(value: unknown): boolean {
  return isBoundedString(value, KANBAN_LIMITS.stepText);
}

function isLinkUrl(value: unknown): boolean {
  return isBoundedString(value, KANBAN_LIMITS.url);
}

function isLinkKind(value: unknown): boolean {
  return isOneOf(KANBAN_LINK_KINDS, value);
}

function isCurrency(value: unknown): boolean {
  return isString(value) && /^[A-Z]{3}$/.test(value);
}

function isMinor(value: unknown): boolean {
  return integerInRange(value, 0, KANBAN_LIMITS.valueMinor);
}

function isDueAt(value: unknown): boolean {
  if (!isString(value) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  return isDay(value.slice(0, 10)) && Number(value.slice(11, 13)) < 24 && Number(value.slice(14, 16)) < 60;
}

function isStepInput(value: unknown): boolean {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["text", "done", "dueAt", "agentId"]) &&
    isStepText(value.text) &&
    typeof value.done === "boolean" &&
    isNullable(value.dueAt, isDueAt) &&
    isNullable(value.agentId, isIdentifier)
  );
}

function isLinkInput(value: unknown): boolean {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["kind", "title", "url"]) &&
    isLinkKind(value.kind) &&
    isBoundedString(value.title, KANBAN_LIMITS.name) &&
    isLinkUrl(value.url)
  );
}

function isCardEdit(value: DynamicRecord): boolean {
  return (
    isOptional(value.number, (item) => isBoundedString(item, KANBAN_LIMITS.number)) &&
    isOptional(value.currency, isCurrency) &&
    isOptional(value.customerId, (item) => item === null || isIdentifier(item)) &&
    isOptional(value.customerName, (item) => isBoundedString(item, KANBAN_LIMITS.name)) &&
    isNullable(value.valueMinor, isMinor) &&
    isNullable(value.startsOn, isDay) &&
    isNullable(value.closesOn, isDay) &&
    isOptional(
      value.steps,
      (items) => Array.isArray(items) && items.length <= KANBAN_LIMITS.steps && items.every(isStepInput),
    ) &&
    isOptional(
      value.links,
      (items) => Array.isArray(items) && items.length <= KANBAN_LIMITS.links && items.every(isLinkInput),
    )
  );
}

const isDescription = (value: unknown) => isBoundedString(value, KANBAN_LIMITS.description);
const isNotes = (value: unknown) => isBoundedString(value, KANBAN_LIMITS.notes);

export function isKanbanChange(value: unknown): value is KanbanChange {
  if (!isDynamicRecord(value) || !isString(value.kind)) return false;
  switch (value.kind) {
    case "kanban-create":
      return (
        hasOnly(value, ["kind", "name", "description", "phases", "currency"]) &&
        isOptional(value.currency, isCurrency) &&
        isName(value.name) &&
        isOptional(value.description, isDescription) &&
        Array.isArray(value.phases) &&
        value.phases.length <= KANBAN_LIMITS.initialPhases &&
        value.phases.every(isName)
      );
    case "kanban-update":
      return (
        hasOnly(value, ["kind", "kanbanId", "name", "description", "agentId", "currency"]) &&
        isOptional(value.currency, isCurrency) &&
        isIdentifier(value.kanbanId) &&
        isOptional(value.name, isName) &&
        isOptional(value.description, isDescription) &&
        isOptional(value.agentId, (agentId) => agentId === null || isIdentifier(agentId))
      );
    case "kanban-move":
      return hasOnly(value, ["kind", "kanbanId", "index"]) && isIdentifier(value.kanbanId) && isPosition(value.index);
    case "kanban-delete":
      return hasOnly(value, ["kind", "kanbanId"]) && isIdentifier(value.kanbanId);
    case "phase-create":
      return (
        hasOnly(value, ["kind", "kanbanId", "name", "tone"]) &&
        isIdentifier(value.kanbanId) &&
        isName(value.name) &&
        isOptional(value.tone, isTone)
      );
    case "phase-update":
      return (
        hasOnly(value, ["kind", "phaseId", "name", "tone"]) &&
        isIdentifier(value.phaseId) &&
        isOptional(value.name, isName) &&
        isOptional(value.tone, isTone)
      );
    case "phase-move":
      return hasOnly(value, ["kind", "phaseId", "index"]) && isIdentifier(value.phaseId) && isPosition(value.index);
    case "phase-delete":
      return (
        hasOnly(value, ["kind", "phaseId", "moveCardsTo"]) &&
        isIdentifier(value.phaseId) &&
        isOptional(value.moveCardsTo, isIdentifier)
      );
    case "tag-create":
      return (
        hasOnly(value, ["kind", "kanbanId", "name", "tone"]) &&
        isIdentifier(value.kanbanId) &&
        isName(value.name) &&
        isOptional(value.tone, isTone)
      );
    case "tag-update":
      return (
        hasOnly(value, ["kind", "tagId", "name", "tone"]) &&
        isIdentifier(value.tagId) &&
        isOptional(value.name, isName) &&
        isOptional(value.tone, isTone)
      );
    case "tag-delete":
      return hasOnly(value, ["kind", "tagId"]) && isIdentifier(value.tagId);
    case "card-create":
      return (
        hasOnly(value, ["kind", "phaseId", "title", "notes", "tagIds", ...CARD_EDIT_KEYS]) &&
        isCardEdit(value) &&
        isIdentifier(value.phaseId) &&
        isName(value.title) &&
        isOptional(value.notes, isNotes) &&
        isOptional(value.tagIds, (ids) => isIdList(ids, KANBAN_LIMITS.cardTags))
      );
    case "card-update":
      return (
        hasOnly(value, ["kind", "cardId", "title", "notes", "tagIds", ...CARD_EDIT_KEYS]) &&
        isCardEdit(value) &&
        isIdentifier(value.cardId) &&
        isOptional(value.title, isName) &&
        isOptional(value.notes, isNotes) &&
        isOptional(value.tagIds, (ids) => isIdList(ids, KANBAN_LIMITS.cardTags))
      );
    case "card-move":
      return (
        hasOnly(value, ["kind", "cardId", "phaseId", "index"]) &&
        isIdentifier(value.cardId) &&
        isIdentifier(value.phaseId) &&
        isPosition(value.index)
      );
    case "card-delete":
      return hasOnly(value, ["kind", "cardId"]) && isIdentifier(value.cardId);
    default:
      return false;
  }
}

function isNamedTone(value: unknown): boolean {
  return isDynamicRecord(value) && isIdentifier(value.id) && isName(value.name) && isTone(value.tone);
}

function isStep(value: unknown): boolean {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isStepText(value.text) &&
    typeof value.done === "boolean" &&
    (value.dueAt === null || isDueAt(value.dueAt)) &&
    (value.agentId === null || isIdentifier(value.agentId))
  );
}

function isLink(value: unknown): boolean {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isLinkKind(value.kind) &&
    isBoundedString(value.title, KANBAN_LIMITS.name) &&
    isLinkUrl(value.url)
  );
}

function isKanbanCard(value: unknown): value is KanbanCard {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isIdentifier(value.phaseId) &&
    isName(value.title) &&
    isNotes(value.notes) &&
    isIdList(value.tagIds, KANBAN_LIMITS.cardTags) &&
    isBoundedString(value.number, KANBAN_LIMITS.number) &&
    isCurrency(value.currency) &&
    (value.customerId === null || isIdentifier(value.customerId)) &&
    isBoundedString(value.customerName, KANBAN_LIMITS.name) &&
    (value.valueMinor === null || isMinor(value.valueMinor)) &&
    (value.startsOn === null || isDay(value.startsOn)) &&
    (value.closesOn === null || isDay(value.closesOn)) &&
    Array.isArray(value.steps) &&
    value.steps.length <= KANBAN_LIMITS.steps &&
    value.steps.every(isStep) &&
    Array.isArray(value.links) &&
    value.links.length <= KANBAN_LIMITS.links &&
    value.links.every(isLink) &&
    isBoundedString(value.createdAt, 64) &&
    isBoundedString(value.updatedAt, 64)
  );
}

function isKanban(value: unknown): value is Kanban {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isName(value.name) &&
    isDescription(value.description) &&
    (value.agentId === null || isIdentifier(value.agentId)) &&
    isCurrency(value.currency) &&
    Array.isArray(value.phases) &&
    value.phases.length <= KANBAN_LIMITS.phases &&
    value.phases.every(isNamedTone) &&
    Array.isArray(value.tags) &&
    value.tags.length <= KANBAN_LIMITS.tags &&
    value.tags.every(isNamedTone) &&
    Array.isArray(value.cards) &&
    value.cards.length <= KANBAN_LIMITS.cards &&
    value.cards.every(isKanbanCard) &&
    isBoundedString(value.createdAt, 64)
  );
}

export function isKanbanSnapshot(value: unknown): value is KanbanSnapshot {
  return (
    isDynamicRecord(value) &&
    Array.isArray(value.kanbans) &&
    value.kanbans.length <= KANBAN_LIMITS.kanbans &&
    value.kanbans.every(isKanban)
  );
}

export function isKanbanApplyResult(value: unknown): value is KanbanApplyResult {
  return isDynamicRecord(value) && hasOnly(value, ["id"]) && (value.id === null || isIdentifier(value.id));
}
