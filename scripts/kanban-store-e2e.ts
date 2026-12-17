import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isKanbanChange, isKanbanSnapshot, type KanbanChange } from "@openbot/contracts/ipc";
import { KANBAN_CODECS, KANBAN_ROUTES } from "@openbot/contracts/team-protocol/kanban-v1";
import { Effect } from "effect";
import { createKanban } from "../src/backend/urzum/kanban";

const OUT = resolve(import.meta.dirname, "../.openbot-build/kanban-store-e2e");

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "kanban-e2e-"));
  const path = join(dir, "urzum-crm.db");
  const open = () => Effect.runPromise(createKanban({ path }));
  const kanban = await open();
  const apply = (change: KanbanChange) => {
    assert.ok(isKanbanChange(change), `guard refused ${change.kind}`);
    return Effect.runPromise(kanban.apply(change));
  };
  const snapshot = () => Effect.runPromise(kanban.snapshot());
  const refused = async (change: KanbanChange) => {
    await assert.rejects(apply(change));
  };

  const created = await apply({ kind: "kanban-create", name: "Produto A", phases: ["Novo", "Contato", "Fechado"] });
  assert.ok(created.id);
  const other = await apply({ kind: "kanban-create", name: "Produto B", phases: ["Lead"] });
  assert.ok(other.id);
  await apply({ kind: "kanban-move", kanbanId: other.id, index: 0 });
  assert.deepEqual(
    (await snapshot()).kanbans.map((item) => item.name),
    ["Produto B", "Produto A"],
  );
  await apply({ kind: "kanban-move", kanbanId: other.id, index: 1 });
  assert.deepEqual(
    (await snapshot()).kanbans.map((item) => item.name),
    ["Produto A", "Produto B"],
  );
  let board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.deepEqual(
    board.phases.map((phase) => phase.name),
    ["Novo", "Contato", "Fechado"],
  );
  const [novo, contato, fechado] = board.phases;
  assert.ok(novo && contato && fechado);

  const tag = await apply({ kind: "tag-create", kanbanId: created.id, name: "Quente", tone: "red" });
  assert.ok(tag.id);
  await refused({ kind: "tag-create", kanbanId: created.id, name: "quente" });
  const foreignTag = await apply({ kind: "tag-create", kanbanId: other.id ?? "", name: "Outra" });
  assert.ok(foreignTag.id);

  const one = await apply({ kind: "card-create", phaseId: novo.id, title: "Cliente 1", tagIds: [tag.id] });
  const two = await apply({ kind: "card-create", phaseId: novo.id, title: "Cliente 2" });
  const three = await apply({ kind: "card-create", phaseId: novo.id, title: "Cliente 3" });
  assert.ok(one.id && two.id && three.id);

  await apply({ kind: "card-move", cardId: three.id, phaseId: novo.id, index: 0 });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.deepEqual(
    board.cards.filter((card) => card.phaseId === novo.id).map((card) => card.title),
    ["Cliente 3", "Cliente 1", "Cliente 2"],
  );
  await apply({ kind: "card-move", cardId: one.id, phaseId: contato.id, index: 0 });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.deepEqual(
    board.cards.filter((card) => card.phaseId === novo.id).map((card) => card.title),
    ["Cliente 3", "Cliente 2"],
  );
  assert.deepEqual(board.cards.find((card) => card.id === one.id)?.tagIds, [tag.id]);

  await apply({
    kind: "card-update",
    cardId: one.id,
    number: "2050TEXP",
    customerId: "customer-1",
    customerName: "Reginaldo José",
    valueMinor: 4200530,
    startsOn: "2026-12-03",
    closesOn: null,
    steps: [
      { text: "Ligar para o cliente", done: true },
      { text: "  ", done: false },
      { text: "Mandar WhatsApp", done: false, dueAt: "2026-12-18T14:30", agentId: "agent-9" },
    ],
    links: [
      { kind: "document", title: "Proposta", url: "https://example.com/proposta" },
      { kind: "agenda", title: "", url: "" },
    ],
  });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  const detailed = board.cards.find((card) => card.id === one.id);
  assert.equal(detailed?.number, "2050TEXP");
  assert.equal(board.currency, "BRL");
  assert.equal(detailed?.currency, "BRL");
  await apply({ kind: "kanban-update", kanbanId: board.id, currency: "USD" });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.equal(board.currency, "USD");
  assert.ok(board.cards.every((card) => card.currency === "USD"));
  assert.equal(detailed?.customerId, "customer-1");
  assert.equal(detailed?.customerName, "Reginaldo José");
  assert.equal(detailed?.valueMinor, 4200530);
  assert.equal(detailed?.startsOn, "2026-12-03");
  assert.equal(detailed?.closesOn, null);
  assert.deepEqual(
    detailed?.steps.map((step) => [step.text, step.done]),
    [
      ["Ligar para o cliente", true],
      ["Mandar WhatsApp", false],
    ],
  );
  assert.deepEqual(
    detailed?.links.map((link) => link.kind),
    ["document"],
  );
  await apply({ kind: "card-update", cardId: one.id, customerId: null, valueMinor: null });
  board = (await snapshot()).kanbans[0];
  const wireSnapshot = KANBAN_CODECS.get(KANBAN_ROUTES.snapshot);
  const wireApply = KANBAN_CODECS.get(KANBAN_ROUTES.apply);
  assert.ok(wireSnapshot && wireApply);
  const received = wireSnapshot.response(200, await snapshot());
  assert.deepEqual(received, JSON.parse(JSON.stringify(await snapshot())));
  assert.ok(isKanbanSnapshot(received));
  const detailChange: KanbanChange = {
    kind: "card-update",
    cardId: one.id,
    customerId: "customer-2",
    customerName: "Outro",
    valueMinor: 100,
    startsOn: "2026-01-02",
    closesOn: null,
    steps: [{ text: "a", done: false }],
    links: [{ kind: "agenda", title: "", url: "https://example.com" }],
  };
  assert.deepEqual(wireApply.request(detailChange), detailChange);
  const cleared = board?.cards.find((card) => card.id === one.id);
  assert.equal(cleared?.customerId, null);
  assert.equal(cleared?.customerName, "");
  assert.equal(cleared?.valueMinor, null);
  assert.equal(cleared?.steps.length, 2);

  await refused({ kind: "phase-delete", phaseId: contato.id });
  await apply({ kind: "phase-delete", phaseId: contato.id, moveCardsTo: fechado.id });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.equal(board.phases.length, 2);
  assert.equal(board.cards.find((card) => card.id === one.id)?.phaseId, fechado.id);

  await apply({ kind: "phase-move", phaseId: fechado.id, index: 0 });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.deepEqual(
    board.phases.map((phase) => phase.name),
    ["Fechado", "Novo"],
  );

  await apply({ kind: "kanban-update", kanbanId: created.id, agentId: "agent-1", name: "Produto A2" });
  await apply({ kind: "tag-delete", tagId: tag.id });
  board = (await snapshot()).kanbans[0];
  assert.ok(board);
  assert.equal(board.agentId, "agent-1");
  assert.equal(board.name, "Produto A2");
  assert.deepEqual(board.cards.find((card) => card.id === one.id)?.tagIds, [tag.id]);

  await Effect.runPromise(kanban.close());
  const reopened = await open();
  const persisted = await Effect.runPromise(reopened.snapshot());
  assert.equal(persisted.kanbans.length, 2);
  await Effect.runPromise(reopened.apply({ kind: "kanban-delete", kanbanId: created.id }));
  assert.equal((await Effect.runPromise(reopened.snapshot())).kanbans.length, 1);
  await Effect.runPromise(reopened.close());

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify({ ok: true }, null, 2)}\n`);
  rmSync(dir, { recursive: true, force: true });
}

await main();
