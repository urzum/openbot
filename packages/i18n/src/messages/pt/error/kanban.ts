import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/kanban";

export const messages = {
  "error.kanban.serverTooOld":
    "Este servidor não oferece suporte a quadros Kanban. Atualize o OpenBot no computador que o executa.",
  "error.kanban.missing": "Este item do Kanban não existe mais.",
  "error.kanban.limit": "Este quadro Kanban atingiu o limite.",
  "error.kanban.phaseHasCards": "Mova os cartões para outra fase antes de excluir esta.",
  "error.kanban.lastPhase": "Um quadro Kanban precisa de pelo menos uma fase.",
  "error.kanban.tagExists": "Já existe uma tag com este nome neste quadro.",
  "error.kanban.phaseExists": "Já existe uma fase com este nome neste quadro.",
  "error.kanban.otherBoard": "Este item pertence a outro quadro Kanban.",
  "error.kanban.invalid": "Esta alteração do Kanban não é válida.",
} as const satisfies PartialTranslation<typeof source>;
