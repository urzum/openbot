import { randomUUID } from "node:crypto";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  KANBAN_LIMITS,
  KANBAN_LINK_KINDS,
  KANBAN_TONES,
  type Kanban,
  type KanbanApplyResult,
  type KanbanCard,
  type KanbanCardEdit,
  type KanbanChange,
  type KanbanLink,
  type KanbanPhase,
  type KanbanSnapshot,
  type KanbanStep,
  type KanbanTag,
  type KanbanTone,
} from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord, isOneOf } from "@openbot/contracts/runtime-values";
import { type SourceMessages, sourceText } from "@openbot/i18n/source";
import { databaseRow, databaseRows } from "../database/database-rows";
import { withTransaction } from "../database/sqlite-transaction";
import { KanbanError } from "./kanban-handle";

type KanbanErrorKey = Extract<keyof SourceMessages, `error.kanban.${string}`>;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kanban_boards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  agent_id TEXT,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kanban_phases (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES kanban_boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tone TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS kanban_phases_board ON kanban_phases(board_id, position);
CREATE TABLE IF NOT EXISTS kanban_tags (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES kanban_boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tone TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS kanban_tags_board ON kanban_tags(board_id, position);
CREATE TABLE IF NOT EXISTS kanban_cards (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES kanban_boards(id) ON DELETE CASCADE,
  phase_id TEXT NOT NULL REFERENCES kanban_phases(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS kanban_cards_phase ON kanban_cards(phase_id, position);
CREATE TABLE IF NOT EXISTS kanban_card_crm_tags (
  card_id TEXT NOT NULL REFERENCES kanban_cards(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (card_id, tag_id)
);
CREATE TABLE IF NOT EXISTS kanban_card_tags (
  card_id TEXT NOT NULL REFERENCES kanban_cards(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES kanban_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, tag_id)
);
`;

const CARD_COLUMNS: readonly (readonly [string, string])[] = [
  ["currency", "TEXT NOT NULL DEFAULT 'BRL'"],
  ["number", "TEXT NOT NULL DEFAULT ''"],
  ["customer_id", "TEXT"],
  ["customer_name", "TEXT NOT NULL DEFAULT ''"],
  ["value_minor", "INTEGER"],
  ["starts_on", "TEXT"],
  ["closes_on", "TEXT"],
  ["steps", "TEXT NOT NULL DEFAULT '[]'"],
  ["links", "TEXT NOT NULL DEFAULT '[]'"],
];

const DEFAULT_TONES: readonly KanbanTone[] = ["gray", "blue", "yellow", "orange", "purple", "green"];

type Row = DynamicRecord;

function fail(code: "missing" | "refused", key: KanbanErrorKey): never {
  throw new KanbanError({ code, message: sourceText(key) });
}

function text(row: Row, column: string): string {
  const value = row[column];
  return typeof value === "string" ? value : "";
}

function nullableText(row: Row, column: string): string | null {
  const value = row[column];
  return typeof value === "string" && value !== "" ? value : null;
}

function parseList(row: Row, column: string): unknown[] {
  try {
    const parsed = JSON.parse(text(row, column));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function steps(row: Row): KanbanStep[] {
  const result: KanbanStep[] = [];
  for (const item of parseList(row, "steps")) {
    if (!isDynamicRecord(item)) continue;
    const { id, text: label, done, dueAt, agentId } = item;
    if (typeof id === "string" && typeof label === "string")
      result.push({
        id,
        text: label,
        done: done === true,
        dueAt: typeof dueAt === "string" && dueAt !== "" ? dueAt : null,
        agentId: typeof agentId === "string" && agentId !== "" ? agentId : null,
      });
  }
  return result;
}

function links(row: Row): KanbanLink[] {
  const result: KanbanLink[] = [];
  for (const item of parseList(row, "links")) {
    if (!isDynamicRecord(item)) continue;
    const { id, kind, title, url } = item;
    if (
      typeof id === "string" &&
      typeof title === "string" &&
      typeof url === "string" &&
      isOneOf(KANBAN_LINK_KINDS, kind)
    )
      result.push({ id, kind, title, url });
  }
  return result;
}

function tone(row: Row): KanbanTone {
  const value = row.tone;
  return isOneOf(KANBAN_TONES, value) ? value : "gray";
}

export interface KanbanStoreOptions {
  path: string;
  now?: () => Date;
}

export class KanbanStore {
  readonly #db: DatabaseSync;
  readonly #now: () => Date;

  constructor(options: KanbanStoreOptions) {
    this.#db = new DatabaseSync(options.path);
    this.#db.exec("PRAGMA journal_mode = WAL");
    this.#db.exec("PRAGMA foreign_keys = ON");
    this.#db.exec(SCHEMA);
    this.#migrate();
    this.#now = options.now ?? (() => new Date());
  }

  #migrate(): void {
    const present = new Set(
      databaseRows(this.#db.prepare("PRAGMA table_info(kanban_cards)").all()).map((row) => text(row, "name")),
    );
    for (const [column, definition] of CARD_COLUMNS)
      if (!present.has(column)) this.#db.exec(`ALTER TABLE kanban_cards ADD COLUMN ${column} ${definition}`);
    const boardColumns = new Set(
      databaseRows(this.#db.prepare("PRAGMA table_info(kanban_boards)").all()).map((row) => text(row, "name")),
    );
    if (!boardColumns.has("currency"))
      this.#db.exec("ALTER TABLE kanban_boards ADD COLUMN currency TEXT NOT NULL DEFAULT 'BRL'");
  }

  close(): void {
    this.#db.close();
  }

  snapshot(): KanbanSnapshot {
    const rows = (sql: string): Row[] => databaseRows(this.#db.prepare(sql).all());
    const phases = rows("SELECT * FROM kanban_phases ORDER BY position");
    const tags = rows("SELECT * FROM kanban_tags ORDER BY position");
    const cards = rows("SELECT * FROM kanban_cards ORDER BY position");
    const cardTags = rows("SELECT * FROM kanban_card_crm_tags");
    const tagIdsByCard = new Map<string, string[]>();
    for (const row of cardTags) {
      const list = tagIdsByCard.get(text(row, "card_id")) ?? [];
      list.push(text(row, "tag_id"));
      tagIdsByCard.set(text(row, "card_id"), list);
    }
    const kanbans: Kanban[] = rows("SELECT * FROM kanban_boards ORDER BY position").map((board) => {
      const boardId = text(board, "id");
      const boardCurrency = text(board, "currency") || "BRL";
      const phaseList: KanbanPhase[] = phases
        .filter((row) => text(row, "board_id") === boardId)
        .map((row) => ({ id: text(row, "id"), name: text(row, "name"), tone: tone(row) }));
      const tagList: KanbanTag[] = tags
        .filter((row) => text(row, "board_id") === boardId)
        .map((row) => ({ id: text(row, "id"), name: text(row, "name"), tone: tone(row) }));
      const cardList: KanbanCard[] = cards
        .filter((row) => text(row, "board_id") === boardId)
        .map((row) => ({
          id: text(row, "id"),
          phaseId: text(row, "phase_id"),
          title: text(row, "title"),
          notes: text(row, "notes"),
          tagIds: tagIdsByCard.get(text(row, "id")) ?? [],
          number: text(row, "number"),
          currency: boardCurrency,
          customerId: nullableText(row, "customer_id"),
          customerName: text(row, "customer_name"),
          valueMinor: typeof row.value_minor === "number" ? row.value_minor : null,
          startsOn: nullableText(row, "starts_on"),
          closesOn: nullableText(row, "closes_on"),
          steps: steps(row),
          links: links(row),
          createdAt: text(row, "created_at"),
          updatedAt: text(row, "updated_at"),
        }));
      const agentId = board.agent_id;
      return {
        currency: boardCurrency,
        id: boardId,
        name: text(board, "name"),
        description: text(board, "description"),
        agentId: typeof agentId === "string" ? agentId : null,
        phases: phaseList,
        tags: tagList,
        cards: cardList,
        createdAt: text(board, "created_at"),
      };
    });
    return { kanbans };
  }

  apply(change: KanbanChange): KanbanApplyResult {
    return withTransaction(this.#db, () => this.#run(change));
  }

  #one(sql: string, ...params: SQLInputValue[]): Row | undefined {
    return databaseRow(this.#db.prepare(sql).get(...params)) ?? undefined;
  }

  #all(sql: string, ...params: SQLInputValue[]): Row[] {
    return databaseRows(this.#db.prepare(sql).all(...params));
  }

  #exec(sql: string, ...params: SQLInputValue[]): void {
    this.#db.prepare(sql).run(...params);
  }

  #count(sql: string, ...params: SQLInputValue[]): number {
    const row = this.#one(sql, ...params);
    const value = row ? Object.values(row)[0] : 0;
    return typeof value === "number" ? value : 0;
  }

  #stamp(): string {
    return this.#now().toISOString();
  }

  #board(boardId: string): Row {
    return this.#one("SELECT * FROM kanban_boards WHERE id = ?", boardId) ?? fail("missing", "error.kanban.missing");
  }

  #phase(phaseId: string): Row {
    return this.#one("SELECT * FROM kanban_phases WHERE id = ?", phaseId) ?? fail("missing", "error.kanban.missing");
  }

  #tag(tagId: string): Row {
    return this.#one("SELECT * FROM kanban_tags WHERE id = ?", tagId) ?? fail("missing", "error.kanban.missing");
  }

  #card(cardId: string): Row {
    return this.#one("SELECT * FROM kanban_cards WHERE id = ?", cardId) ?? fail("missing", "error.kanban.missing");
  }

  #sameName(table: "kanban_phases" | "kanban_tags", boardId: string, name: string, exceptId: string | null): boolean {
    return (
      this.#count(
        `SELECT COUNT(*) FROM ${table} WHERE board_id = ? AND lower(name) = lower(?) AND id IS NOT ?`,
        boardId,
        name.trim(),
        exceptId,
      ) > 0
    );
  }

  #nextPosition(sql: string, ...params: SQLInputValue[]): number {
    return this.#count(sql, ...params);
  }

  #insertPhase(boardId: string, name: string, toneName: KanbanTone): string {
    if (this.#count("SELECT COUNT(*) FROM kanban_phases WHERE board_id = ?", boardId) >= KANBAN_LIMITS.phases)
      fail("refused", "error.kanban.limit");
    if (this.#sameName("kanban_phases", boardId, name, null)) fail("refused", "error.kanban.phaseExists");
    const id = randomUUID();
    const position = this.#nextPosition("SELECT COUNT(*) FROM kanban_phases WHERE board_id = ?", boardId);
    this.#exec(
      "INSERT INTO kanban_phases (id, board_id, name, tone, position) VALUES (?, ?, ?, ?, ?)",
      id,
      boardId,
      name.trim(),
      toneName,
      position,
    );
    return id;
  }

  #renumber(table: "kanban_phases" | "kanban_cards", scopeColumn: "board_id" | "phase_id", scopeId: string): void {
    const rows = this.#all(`SELECT id FROM ${table} WHERE ${scopeColumn} = ? ORDER BY position, rowid`, scopeId);
    rows.forEach((row, index) => {
      this.#exec(`UPDATE ${table} SET position = ? WHERE id = ?`, index, text(row, "id"));
    });
  }

  #place(
    table: "kanban_phases" | "kanban_cards",
    scopeColumn: "board_id" | "phase_id",
    id: string,
    scopeId: string,
    index: number,
  ): void {
    const others = this.#all(
      `SELECT id FROM ${table} WHERE ${scopeColumn} = ? AND id != ? ORDER BY position, rowid`,
      scopeId,
      id,
    ).map((row) => text(row, "id"));
    others.splice(Math.min(index, others.length), 0, id);
    others.forEach((itemId, position) => {
      this.#exec(`UPDATE ${table} SET position = ? WHERE id = ?`, position, itemId);
    });
  }

  #uniqueTags(tagIds: readonly string[]): string[] {
    return [...new Set(tagIds)];
  }

  #applyDetails(cardId: string, edit: KanbanCardEdit): void {
    if (edit.currency !== undefined)
      this.#exec("UPDATE kanban_cards SET currency = ? WHERE id = ?", edit.currency, cardId);
    if (edit.number !== undefined)
      this.#exec("UPDATE kanban_cards SET number = ? WHERE id = ?", edit.number.trim(), cardId);
    if (edit.customerId !== undefined) {
      this.#exec("UPDATE kanban_cards SET customer_id = ? WHERE id = ?", edit.customerId, cardId);
      if (edit.customerId === null) this.#exec("UPDATE kanban_cards SET customer_name = '' WHERE id = ?", cardId);
    }
    if (edit.customerName !== undefined)
      this.#exec("UPDATE kanban_cards SET customer_name = ? WHERE id = ?", edit.customerName, cardId);
    if (edit.valueMinor !== undefined)
      this.#exec("UPDATE kanban_cards SET value_minor = ? WHERE id = ?", edit.valueMinor, cardId);
    if (edit.startsOn !== undefined)
      this.#exec("UPDATE kanban_cards SET starts_on = ? WHERE id = ?", edit.startsOn, cardId);
    if (edit.closesOn !== undefined)
      this.#exec("UPDATE kanban_cards SET closes_on = ? WHERE id = ?", edit.closesOn, cardId);
    if (edit.steps !== undefined) {
      const kept: KanbanStep[] = edit.steps
        .filter((step) => step.text.trim() !== "")
        .map((step) => ({
          id: randomUUID(),
          text: step.text.trim(),
          done: step.done,
          dueAt: step.dueAt ?? null,
          agentId: step.agentId ?? null,
        }));
      this.#exec("UPDATE kanban_cards SET steps = ? WHERE id = ?", JSON.stringify(kept), cardId);
    }
    if (edit.links !== undefined) {
      const kept: KanbanLink[] = edit.links
        .filter((link) => link.url.trim() !== "")
        .map((link) => ({
          id: randomUUID(),
          kind: link.kind,
          title: link.title.trim(),
          url: link.url.trim(),
        }));
      this.#exec("UPDATE kanban_cards SET links = ? WHERE id = ?", JSON.stringify(kept), cardId);
    }
  }

  #setCardTags(cardId: string, tagIds: readonly string[]): void {
    this.#exec("DELETE FROM kanban_card_crm_tags WHERE card_id = ?", cardId);
    for (const tagId of tagIds)
      this.#exec("INSERT INTO kanban_card_crm_tags (card_id, tag_id) VALUES (?, ?)", cardId, tagId);
  }

  #run(change: KanbanChange): KanbanApplyResult {
    switch (change.kind) {
      case "kanban-create": {
        if (this.#count("SELECT COUNT(*) FROM kanban_boards") >= KANBAN_LIMITS.kanbans)
          fail("refused", "error.kanban.limit");
        const id = randomUUID();
        const position = this.#count("SELECT COALESCE(MAX(position) + 1, 0) FROM kanban_boards");
        this.#exec(
          "INSERT INTO kanban_boards (id, name, description, agent_id, currency, position, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?)",
          id,
          change.name.trim(),
          change.description ?? "",
          change.currency ?? "BRL",
          position,
          this.#stamp(),
        );
        const seen = new Set<string>();
        change.phases.forEach((name, index) => {
          const key = name.trim().toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          this.#insertPhase(id, name, DEFAULT_TONES[index % DEFAULT_TONES.length] ?? "gray");
        });
        return { id };
      }
      case "kanban-update": {
        this.#board(change.kanbanId);
        if (change.name !== undefined)
          this.#exec("UPDATE kanban_boards SET name = ? WHERE id = ?", change.name.trim(), change.kanbanId);
        if (change.description !== undefined)
          this.#exec("UPDATE kanban_boards SET description = ? WHERE id = ?", change.description, change.kanbanId);
        if (change.agentId !== undefined)
          this.#exec("UPDATE kanban_boards SET agent_id = ? WHERE id = ?", change.agentId, change.kanbanId);
        if (change.currency !== undefined)
          this.#exec("UPDATE kanban_boards SET currency = ? WHERE id = ?", change.currency, change.kanbanId);
        return { id: change.kanbanId };
      }
      case "kanban-move": {
        this.#board(change.kanbanId);
        const others = this.#all(
          "SELECT id FROM kanban_boards WHERE id != ? ORDER BY position, rowid",
          change.kanbanId,
        ).map((row) => text(row, "id"));
        others.splice(Math.min(change.index, others.length), 0, change.kanbanId);
        others.forEach((itemId, position) => {
          this.#exec("UPDATE kanban_boards SET position = ? WHERE id = ?", position, itemId);
        });
        return { id: change.kanbanId };
      }
      case "kanban-delete": {
        this.#board(change.kanbanId);
        this.#exec("DELETE FROM kanban_cards WHERE board_id = ?", change.kanbanId);
        this.#exec("DELETE FROM kanban_boards WHERE id = ?", change.kanbanId);
        return { id: null };
      }
      case "phase-create": {
        this.#board(change.kanbanId);
        return { id: this.#insertPhase(change.kanbanId, change.name, change.tone ?? "gray") };
      }
      case "phase-update": {
        const phase = this.#phase(change.phaseId);
        if (change.name !== undefined) {
          if (this.#sameName("kanban_phases", text(phase, "board_id"), change.name, change.phaseId))
            fail("refused", "error.kanban.phaseExists");
          this.#exec("UPDATE kanban_phases SET name = ? WHERE id = ?", change.name.trim(), change.phaseId);
        }
        if (change.tone !== undefined)
          this.#exec("UPDATE kanban_phases SET tone = ? WHERE id = ?", change.tone, change.phaseId);
        return { id: change.phaseId };
      }
      case "phase-move": {
        const phase = this.#phase(change.phaseId);
        this.#place("kanban_phases", "board_id", change.phaseId, text(phase, "board_id"), change.index);
        return { id: change.phaseId };
      }
      case "phase-delete": {
        const phase = this.#phase(change.phaseId);
        const boardId = text(phase, "board_id");
        if (this.#count("SELECT COUNT(*) FROM kanban_phases WHERE board_id = ?", boardId) <= 1)
          fail("refused", "error.kanban.lastPhase");
        const cards = this.#count("SELECT COUNT(*) FROM kanban_cards WHERE phase_id = ?", change.phaseId);
        if (cards > 0) {
          if (change.moveCardsTo === undefined || change.moveCardsTo === change.phaseId)
            fail("refused", "error.kanban.phaseHasCards");
          const target = this.#phase(change.moveCardsTo);
          if (text(target, "board_id") !== boardId) fail("refused", "error.kanban.otherBoard");
          const offset = this.#count("SELECT COUNT(*) FROM kanban_cards WHERE phase_id = ?", change.moveCardsTo);
          this.#exec(
            "UPDATE kanban_cards SET phase_id = ?, position = position + ? WHERE phase_id = ?",
            change.moveCardsTo,
            offset,
            change.phaseId,
          );
        }
        this.#exec("DELETE FROM kanban_phases WHERE id = ?", change.phaseId);
        this.#renumber("kanban_phases", "board_id", boardId);
        return { id: null };
      }
      case "tag-create": {
        this.#board(change.kanbanId);
        if (this.#count("SELECT COUNT(*) FROM kanban_tags WHERE board_id = ?", change.kanbanId) >= KANBAN_LIMITS.tags)
          fail("refused", "error.kanban.limit");
        if (this.#sameName("kanban_tags", change.kanbanId, change.name, null))
          fail("refused", "error.kanban.tagExists");
        const id = randomUUID();
        const position = this.#count("SELECT COUNT(*) FROM kanban_tags WHERE board_id = ?", change.kanbanId);
        this.#exec(
          "INSERT INTO kanban_tags (id, board_id, name, tone, position) VALUES (?, ?, ?, ?, ?)",
          id,
          change.kanbanId,
          change.name.trim(),
          change.tone ?? "blue",
          position,
        );
        return { id };
      }
      case "tag-update": {
        const tag = this.#tag(change.tagId);
        if (change.name !== undefined) {
          if (this.#sameName("kanban_tags", text(tag, "board_id"), change.name, change.tagId))
            fail("refused", "error.kanban.tagExists");
          this.#exec("UPDATE kanban_tags SET name = ? WHERE id = ?", change.name.trim(), change.tagId);
        }
        if (change.tone !== undefined)
          this.#exec("UPDATE kanban_tags SET tone = ? WHERE id = ?", change.tone, change.tagId);
        return { id: change.tagId };
      }
      case "tag-delete": {
        this.#tag(change.tagId);
        this.#exec("DELETE FROM kanban_tags WHERE id = ?", change.tagId);
        return { id: null };
      }
      case "card-create": {
        const phase = this.#phase(change.phaseId);
        const boardId = text(phase, "board_id");
        if (this.#count("SELECT COUNT(*) FROM kanban_cards WHERE board_id = ?", boardId) >= KANBAN_LIMITS.cards)
          fail("refused", "error.kanban.limit");
        const tagIds = this.#uniqueTags(change.tagIds ?? []);
        const id = randomUUID();
        const stamp = this.#stamp();
        const position = this.#count("SELECT COUNT(*) FROM kanban_cards WHERE phase_id = ?", change.phaseId);
        this.#exec(
          "INSERT INTO kanban_cards (id, board_id, phase_id, title, notes, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          id,
          boardId,
          change.phaseId,
          change.title.trim(),
          change.notes ?? "",
          position,
          stamp,
          stamp,
        );
        this.#setCardTags(id, tagIds);
        this.#applyDetails(id, change);
        return { id };
      }
      case "card-update": {
        this.#card(change.cardId);
        if (change.title !== undefined)
          this.#exec("UPDATE kanban_cards SET title = ? WHERE id = ?", change.title.trim(), change.cardId);
        if (change.notes !== undefined)
          this.#exec("UPDATE kanban_cards SET notes = ? WHERE id = ?", change.notes, change.cardId);
        if (change.tagIds !== undefined) this.#setCardTags(change.cardId, this.#uniqueTags(change.tagIds));
        this.#applyDetails(change.cardId, change);
        this.#exec("UPDATE kanban_cards SET updated_at = ? WHERE id = ?", this.#stamp(), change.cardId);
        return { id: change.cardId };
      }
      case "card-move": {
        const card = this.#card(change.cardId);
        const phase = this.#phase(change.phaseId);
        if (text(phase, "board_id") !== text(card, "board_id")) fail("refused", "error.kanban.otherBoard");
        const previous = text(card, "phase_id");
        this.#exec(
          "UPDATE kanban_cards SET phase_id = ?, updated_at = ? WHERE id = ?",
          change.phaseId,
          this.#stamp(),
          change.cardId,
        );
        this.#place("kanban_cards", "phase_id", change.cardId, change.phaseId, change.index);
        if (previous !== change.phaseId) this.#renumber("kanban_cards", "phase_id", previous);
        return { id: change.cardId };
      }
      case "card-delete": {
        const card = this.#card(change.cardId);
        this.#exec("DELETE FROM kanban_cards WHERE id = ?", change.cardId);
        this.#renumber("kanban_cards", "phase_id", text(card, "phase_id"));
        return { id: null };
      }
    }
  }
}
