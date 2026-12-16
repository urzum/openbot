import { integerInRange, isBoundedString, isIdentifier } from "./ipc-bounded-values";
import { type DynamicRecord, isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const KANBAN_LIMITS = {
  kanbans: 100,
  phases: 30,
  tags: 100,
  cards: 5_000,
  cardTags: 30,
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

export interface KanbanCard {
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
  phases: KanbanPhase[];
  tags: KanbanTag[];
  cards: KanbanCard[];
  createdAt: string;
}

export interface KanbanSnapshot {
  kanbans: Kanban[];
}

export type KanbanChange =
  | { kind: "kanban-create"; name: string; description?: string; phases: string[] }
  | { kind: "kanban-update"; kanbanId: string; name?: string; description?: string; agentId?: string | null }
  | { kind: "kanban-delete"; kanbanId: string }
  | { kind: "phase-create"; kanbanId: string; name: string; tone?: KanbanTone }
  | { kind: "phase-update"; phaseId: string; name?: string; tone?: KanbanTone }
  | { kind: "phase-move"; phaseId: string; index: number }
  | { kind: "phase-delete"; phaseId: string; moveCardsTo?: string }
  | { kind: "tag-create"; kanbanId: string; name: string; tone?: KanbanTone }
  | { kind: "tag-update"; tagId: string; name?: string; tone?: KanbanTone }
  | { kind: "tag-delete"; tagId: string }
  | { kind: "card-create"; phaseId: string; title: string; notes?: string; tagIds?: string[] }
  | { kind: "card-update"; cardId: string; title?: string; notes?: string; tagIds?: string[] }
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

const isDescription = (value: unknown) => isBoundedString(value, KANBAN_LIMITS.description);
const isNotes = (value: unknown) => isBoundedString(value, KANBAN_LIMITS.notes);

export function isKanbanChange(value: unknown): value is KanbanChange {
  if (!isDynamicRecord(value) || !isString(value.kind)) return false;
  switch (value.kind) {
    case "kanban-create":
      return (
        hasOnly(value, ["kind", "name", "description", "phases"]) &&
        isName(value.name) &&
        isOptional(value.description, isDescription) &&
        Array.isArray(value.phases) &&
        value.phases.length <= KANBAN_LIMITS.initialPhases &&
        value.phases.every(isName)
      );
    case "kanban-update":
      return (
        hasOnly(value, ["kind", "kanbanId", "name", "description", "agentId"]) &&
        isIdentifier(value.kanbanId) &&
        isOptional(value.name, isName) &&
        isOptional(value.description, isDescription) &&
        isOptional(value.agentId, (agentId) => agentId === null || isIdentifier(agentId))
      );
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
        hasOnly(value, ["kind", "phaseId", "title", "notes", "tagIds"]) &&
        isIdentifier(value.phaseId) &&
        isName(value.title) &&
        isOptional(value.notes, isNotes) &&
        isOptional(value.tagIds, (ids) => isIdList(ids, KANBAN_LIMITS.cardTags))
      );
    case "card-update":
      return (
        hasOnly(value, ["kind", "cardId", "title", "notes", "tagIds"]) &&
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

function isKanbanCard(value: unknown): value is KanbanCard {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isIdentifier(value.phaseId) &&
    isName(value.title) &&
    isNotes(value.notes) &&
    isIdList(value.tagIds, KANBAN_LIMITS.cardTags) &&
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
