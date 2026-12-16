import { defineMessages } from "../../../message";

export const messages = defineMessages("error.kanban", {
  "error.kanban.serverTooOld":
    "This server does not support Kanban boards. Update OpenBot on the computer that runs it.",
  "error.kanban.missing": "This Kanban item no longer exists.",
  "error.kanban.limit": "This Kanban board reached its limit.",
  "error.kanban.phaseHasCards": "Move the cards out of this phase before you delete it.",
  "error.kanban.lastPhase": "A Kanban board needs at least one phase.",
  "error.kanban.tagExists": "A tag with this name already exists on this board.",
  "error.kanban.phaseExists": "A phase with this name already exists on this board.",
  "error.kanban.otherBoard": "This item belongs to another Kanban board.",
  "error.kanban.invalid": "This Kanban change is not valid.",
});
