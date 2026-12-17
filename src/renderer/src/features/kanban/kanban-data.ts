import { toast } from "@openbot/ui";
import type { KanbanCustomer, KanbanCustomerDraft, KanbanTag } from "@openbot/ui/features/kanban/kanban-model";
import { useText } from "@openbot/ui/text";
import { createSignal, onCleanup } from "solid-js";
import { desktopCrmHost } from "../crm/crm-port";
import { createKanbanController, type KanbanController } from "./kanban-controller";
import { desktopKanbanHost } from "./kanban-port";

const CUSTOMER_PAGES = 10;
const CUSTOMER_REFRESH_MS = 60_000;

export interface KanbanData {
  kanban: KanbanController;
  customers: () => readonly KanbanCustomer[];
  tags: () => readonly KanbanTag[];
  saveCustomer: (draft: KanbanCustomerDraft) => Promise<string | null>;
  createTag: (label: string) => Promise<string | null>;
  boardsOf: (customerId: string) => readonly string[];
}

export function createKanbanData(serverId: string): KanbanData {
  const { t, errorMessage } = useText();
  const crm = desktopCrmHost(serverId);
  const kanban = createKanbanController(desktopKanbanHost(serverId));
  const [customers, setCustomers] = createSignal<readonly KanbanCustomer[]>([]);
  const [tags, setTags] = createSignal<readonly KanbanTag[]>([]);
  let disposed = false;
  let running = false;
  let again = false;

  async function load(): Promise<void> {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        const loaded: KanbanCustomer[] = [];
        try {
          const overview = await crm.overview();
          if (!disposed) setTags(overview.tags.map((tag) => ({ id: tag.id, label: tag.label })));
          let after: number | undefined;
          for (let page = 0; page < CUSTOMER_PAGES; page += 1) {
            const result = await crm.customers(after);
            for (const customer of result.customers)
              loaded.push({
                id: customer.id,
                name: customer.name,
                contactName: customer.contactName,
                contactEmail: customer.contactEmail,
                phone: customer.phone,
                taxId: customer.taxId,
                address: customer.address,
                ownerAgentId: customer.ownerAgentId,
                currency: customer.currency,
                revision: customer.revision,
              });
            if (result.next === null) break;
            after = result.next;
          }
        } catch {
          continue;
        }
        if (!disposed) setCustomers(loaded);
      } while (again && !disposed);
    } finally {
      running = false;
    }
  }

  const timer = setInterval(() => void load(), CUSTOMER_REFRESH_MS);
  const stopChanges = crm.onChanged(() => void load());
  onCleanup(() => {
    disposed = true;
    clearInterval(timer);
    stopChanges();
  });
  void load();

  const saveCustomer = async (draft: KanbanCustomerDraft): Promise<string | null> => {
    const text = {
      contactName: draft.contactName.trim(),
      contactEmail: draft.contactEmail.trim(),
      phone: draft.phone.trim(),
      taxId: draft.taxId.trim(),
      address: draft.address.trim(),
    };
    try {
      if (draft.id === null) {
        const created = await crm.apply({
          kind: "customer-create",
          customer: {
            name: draft.name.trim(),
            currency: draft.currency,
            ...text,
            ...(draft.ownerAgentId === "" ? {} : { ownerAgentId: draft.ownerAgentId }),
          },
        });
        await load();
        return created.ok ? created.id : null;
      }
      const updated = await crm.apply({
        kind: "customer-update",
        customerId: draft.id,
        patch: {
          name: draft.name.trim(),
          ...text,
          currency: draft.currency,
          ownerAgentId: draft.ownerAgentId === "" ? null : draft.ownerAgentId,
        },
        baseRevision: draft.revision,
      });
      await load();
      if (!updated.ok) {
        toast.error(t("kanban.customer.conflict"));
        return null;
      }
      return draft.id;
    } catch (error) {
      toast.error(errorMessage(error, t("kanban.customer.failed")));
      return null;
    }
  };

  const createTag = async (label: string): Promise<string | null> => {
    try {
      const created = await crm.apply({ kind: "tag-create", label });
      await load();
      if (!created.ok) return null;
      return created.id ?? tags().find((tag) => tag.label === label)?.id ?? null;
    } catch (error) {
      toast.error(errorMessage(error, t("kanban.customer.failed")));
      return null;
    }
  };

  const boardsOf = (customerId: string): readonly string[] =>
    (kanban.data()?.kanbans ?? []).flatMap((board) =>
      board.cards.some((card) => card.customerId === customerId) ? [board.name] : [],
    );

  return { kanban, customers, tags, saveCustomer, createTag, boardsOf };
}
