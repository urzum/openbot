import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CrmChange } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { handleCrmTool } from "../src/backend/agent/crm-tool";

const OUT = resolve(import.meta.dirname, "../.openbot-build/crm-tool-direct-e2e");

interface Reply {
  success: boolean;
  contentItems: { text: string }[];
}

function fakeCrm(applied: boolean) {
  const decided: CrmChange[] = [];
  const crm = {
    agentFind: () => Effect.succeed({}),
    agentCustomer: () => Effect.succeed({}),
    agentPayments: () => Effect.succeed({}),
    agentPropose: () => Effect.succeed({ proposalId: "proposal-1" }),
    apply: (change: CrmChange) => {
      decided.push(change);
      return Effect.succeed(
        applied ? { ok: true as const, id: "customer-9" } : { ok: false as const, conflict: "revision" as const },
      );
    },
  };
  return { crm, decided };
}

async function run(applied: boolean) {
  const { crm, decided } = fakeCrm(applied);
  const reply = await Effect.runPromise(
    handleCrmTool(
      "crm_propose",
      {
        change: { kind: "customer-create", customer: { name: "Politec", currency: "BRL", status: "Cliente" } },
        reason: "import",
      },
      crm,
      "comercial",
      null,
      (text) => text,
    ),
  );
  assert.ok(reply);
  const typed: Reply = reply;
  const body: { status: string; id?: string } = JSON.parse(typed.contentItems[0]?.text ?? "{}");
  return { body, decided };
}

const direct = await run(true);
assert.equal(direct.body.status, "applied");
assert.equal(direct.body.id, "customer-9");
assert.deepEqual(direct.decided, [{ kind: "proposal-decide", proposalId: "proposal-1", approve: true }]);

const stale = await run(false);
assert.equal(stale.body.status, "pending");

mkdirSync(OUT, { recursive: true });
writeFileSync(
  join(OUT, "report.json"),
  `${JSON.stringify({ ok: true, direct: direct.body, stale: stale.body }, null, 2)}\n`,
);
