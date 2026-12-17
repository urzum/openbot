import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { handleKanbanTool } from "../src/backend/agent/kanban-tool";
import { createKanban } from "../src/backend/urzum/kanban";

const OUT = resolve(import.meta.dirname, "../.openbot-build/kanban-tool-e2e");

interface ToolReply {
  success: boolean;
  contentItems: { text: string }[];
}

interface ToolBody {
  error?: string;
  cardId?: string;
  phase?: string;
  value?: string | null;
  currency?: string;
  closesOn?: string | null;
  canChange?: boolean;
  boards?: { canChange: boolean; phases: unknown[] }[];
  cards?: { steps: string }[];
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "kanban-tool-e2e-"));
  const kanban = await Effect.runPromise(createKanban({ path: join(dir, "urzum-crm.db") }));
  const redact = (text: string) => text;
  const call = async (agent: string, tool: string, args: unknown) => {
    const reply = await Effect.runPromise(handleKanbanTool(tool, args, kanban, agent, redact));
    assert.ok(reply);
    const typed: ToolReply = reply;
    const body: ToolBody = JSON.parse(typed.contentItems[0]?.text ?? "{}");
    return { ok: typed.success, body };
  };

  const created = await Effect.runPromise(
    kanban.apply({ kind: "kanban-create", name: "aFill", phases: ["Lead", "Apresentação", "Proposta"] }),
  );
  assert.ok(created.id);
  const boardId = created.id;
  await Effect.runPromise(
    kanban.apply({ kind: "kanban-update", kanbanId: boardId, agentId: "comercial", currency: "USD" }),
  );

  const overview = await call("outro", "kanban_find", {});
  assert.equal(overview.ok, true);
  const boards = overview.body.boards;
  assert.ok(boards?.[0]);
  assert.equal(boards[0].canChange, false);
  assert.equal(boards[0].phases.length, 3);

  const refused = await call("outro", "kanban_card_create", { boardId, phase: "Lead", title: "Nao deve" });
  assert.equal(refused.ok, false);

  const made = await call("comercial", "kanban_card_create", {
    boardId,
    phase: "apresentação",
    title: "Proposta Politec",
    number: "2051",
    customerId: "customer-1",
    value: "1500.50",
    steps: [{ text: "Enviar proposta", dueAt: "2026-12-20T10:00" }],
  });
  assert.equal(made.ok, true);
  const cardId = String(made.body.cardId);

  const bad = await call("comercial", "kanban_card_move", { cardId, phase: "Inexistente" });
  assert.equal(bad.ok, false);

  const moved = await call("comercial", "kanban_card_move", { cardId, phase: "Proposta" });
  assert.equal(moved.ok, true);

  const detail = await call("outro", "kanban_card", { cardId });
  assert.equal(detail.body.phase, "Proposta");
  assert.equal(detail.body.value, "1500.50");
  assert.equal(detail.body.currency, "USD");
  assert.equal(detail.body.canChange, false);

  const done = await call("comercial", "kanban_step_done", { cardId, step: "Enviar proposta" });
  assert.equal(done.ok, true);
  const after = await call("comercial", "kanban_find", { boardId, customerId: "customer-1" });
  const cards = after.body.cards;
  assert.ok(cards?.[0]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].steps, "1/1 done");

  const updated = await call("comercial", "kanban_card_update", { cardId, value: null, closesOn: "2026-12-30" });
  assert.equal(updated.ok, true);
  const final = await call("comercial", "kanban_card", { cardId });
  assert.equal(final.body.value, null);
  assert.equal(final.body.closesOn, "2026-12-30");

  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, "report.json"),
    JSON.stringify({ ok: true, overview: overview.body, final: final.body }, null, 2),
  );
  await Effect.runPromise(kanban.close());
  rmSync(dir, { recursive: true, force: true });
}

await main();
