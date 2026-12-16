import { KANBAN_CAPABILITY, KANBAN_ROUTES } from "@openbot/contracts/team-protocol/kanban-v1";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { KanbanError } from "../../backend/urzum/kanban-handle";
import { parseKanbanChange } from "../ipc/kanban-inputs";
import type { TeamApiKanban } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin, WEBRTC_FRAME_BODY_BUDGET } from "./request-helpers";

const KANBAN_PATHS: ReadonlySet<string> = new Set(Object.values(KANBAN_ROUTES));

async function run<A>(operation: Effect.Effect<A, KanbanError>): Promise<A> {
  try {
    return await Effect.runPromise(operation);
  } catch (error) {
    if (error instanceof KanbanError) throw new HttpError(error.code === "missing" ? 404 : 400, error.message);
    throw error;
  }
}

function fitted<A>(value: A): A {
  if (Buffer.byteLength(JSON.stringify(value)) > WEBRTC_FRAME_BODY_BUDGET)
    throw new HttpError(413, sourceText("error.kanban.limit"));
  return value;
}

export async function routeKanban(
  context: TeamApiRequestContext,
  kanban: TeamApiKanban | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  const path = url.pathname;
  if (method !== "POST" || !KANBAN_PATHS.has(path)) return "unmatched";
  if (!kanban || !capabilities.has(KANBAN_CAPABILITY))
    throw new HttpError(400, sourceText("error.kanban.serverTooOld"));
  requireAdmin(member);
  const body = await readJson(request);
  switch (path) {
    case KANBAN_ROUTES.snapshot:
      return json(200, fitted(await run(kanban.snapshot())));
    case KANBAN_ROUTES.apply: {
      let change: ReturnType<typeof parseKanbanChange>;
      try {
        change = parseKanbanChange(body);
      } catch {
        throw new HttpError(400, sourceText("error.kanban.invalid"));
      }
      return json(200, await run(kanban.apply(change)));
    }
  }
  return "unmatched";
}
