import {
  KANBAN_LIMITS,
  KANBAN_LINK_KINDS,
  KANBAN_TONES,
  type Kanban,
  type KanbanApplyResult,
  type KanbanChange,
  type KanbanLinkKind,
  type KanbanSnapshot,
  type KanbanTone,
} from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";
import {
  Badge,
  Button,
  buttonVariants,
  Check,
  Checkbox,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ConfirmDialog,
  Dialog,
  Field,
  IconButton,
  Input,
  NativeSelect,
  Pencil,
  Plus,
  Popover,
  SearchSelect,
  Settings,
  Textarea,
  Trash2,
  UserRound,
  X,
} from "@openbot/ui";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { useText } from "@openbot/ui/text";
import type { JSX } from "@solidjs/web";
import { createContext, createEffect, createMemo, createSignal, For, Show, useContext } from "solid-js";
import {
  cnpjDigits,
  dropIndex,
  formatMoney,
  isValidCnpj,
  isValidCpf,
  KANBAN_CURRENCIES,
  KANBAN_DEFAULT_PHASE_TEXT,
  KANBAN_TONE_TEXT,
  type KanbanAgent,
  type KanbanCnpjLookup,
  type KanbanCustomer,
  type KanbanCustomerDraft,
  type KanbanTag,
  type KanbanTaxKind,
  maskTaxId,
  moneyInput,
  parseMoney,
  sameTaxId,
  taxKindOf,
  uniqueName,
  webUrl,
} from "./kanban-model";

export interface KanbanViewProps {
  data: KanbanSnapshot | undefined;
  agents: readonly KanbanAgent[];
  customers?: readonly KanbanCustomer[] | undefined;
  tags?: readonly KanbanTag[] | undefined;
  onCreateTag?: ((label: string) => Promise<string | null>) | undefined;
  openUrl?: ((url: string) => void) | undefined;
  onLookupCnpj?: ((cnpj: string) => Promise<KanbanCnpjLookup>) | undefined;
  onSaveCustomer?: ((draft: KanbanCustomerDraft) => Promise<string | null>) | undefined;
  apply: (change: KanbanChange) => Promise<KanbanApplyResult | null>;
}

type DialogState =
  | { kind: "new-board" }
  | { kind: "settings" }
  | { kind: "delete-board" }
  | { kind: "card"; cardId: string | null; phaseId: string }
  | { kind: "delete-phase"; phaseId: string };

interface DropTarget {
  phaseId: string;
  index: number;
}

function isTone(value: string): value is KanbanTone {
  return KANBAN_TONES.some((tone) => tone === value);
}

function ToneSelect(props: { value: KanbanTone; label: string; onChange: (tone: KanbanTone) => void }) {
  const { t } = useText();
  return (
    <NativeSelect
      size="sm"
      aria-label={props.label}
      value={props.value}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (isTone(next) && next !== props.value) props.onChange(next);
      }}
    >
      <For each={KANBAN_TONES}>{(tone) => <option value={tone}>{t(KANBAN_TONE_TEXT[tone])}</option>}</For>
    </NativeSelect>
  );
}

const KanbanPopupLayer = createContext<() => HTMLElement | undefined>(() => undefined);

function AgentChip(props: { agent: KanbanAgent | undefined; label: string }) {
  return (
    <span class="crm-owner">
      <Show
        when={props.agent}
        keyed
        fallback={
          <span class="crm-owner-none" aria-hidden="true">
            <UserRound />
          </span>
        }
      >
        {(agent) => <AgentAvatar agent={agent} class="crm-avatar-sm" motion="hover" />}
      </Show>
      <span>{props.label}</span>
    </span>
  );
}

const NO_AGENT = "none";

function AgentSelect(props: {
  agents: readonly KanbanAgent[];
  value: string;
  noneLabel: string;
  label: string;
  onChange: (id: string) => void;
}) {
  const mount = useContext(KanbanPopupLayer);
  const options = createMemo(() => [NO_AGENT, ...props.agents.map((agent) => agent.id)]);
  const agentOf = (option: string) => props.agents.find((agent) => agent.id === option);
  const nameOf = (option: string) => (option === NO_AGENT ? props.noneLabel : (agentOf(option)?.name ?? option));
  const idOf = (option: string) => (option === NO_AGENT ? "" : option);
  return (
    <SearchSelect<string>
      mount={mount()}
      options={options()}
      value={props.value === "" ? NO_AGENT : props.value}
      onChange={(option) => {
        const id = idOf(option);
        if (id !== props.value) props.onChange(id);
      }}
      label={nameOf}
      itemContent={(option) => <AgentChip agent={agentOf(option)} label={nameOf(option)} />}
      size="sm"
      class="crm-select"
      aria-label={props.label}
    >
      <AgentChip agent={agentOf(props.value)} label={nameOf(props.value === "" ? NO_AGENT : props.value)} />
    </SearchSelect>
  );
}

function DialogFrame(props: { title: string; wide?: boolean; onClose: () => void; children: JSX.Element }) {
  let body: HTMLDivElement | undefined;
  return (
    <Dialog.Root open onOpenChange={(open: boolean) => !open && props.onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay class="ui-confirm-dialog-overlay">
          <Dialog.Content
            as="section"
            class={
              props.wide ? "ui-confirm-dialog kanban-dialog kanban-dialog-wide" : "ui-confirm-dialog kanban-dialog"
            }
          >
            <div class="kanban-dialog-body" ref={body}>
              <Dialog.Title class="kanban-dialog-title">{props.title}</Dialog.Title>
              <KanbanPopupLayer value={() => body}>{props.children}</KanbanPopupLayer>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function NewBoardDialog(props: {
  onClose: () => void;
  onCreate: (name: string, description: string) => Promise<void>;
}) {
  const { t } = useText();
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const valid = () => name().trim() !== "" && !busy();
  const submit = async () => {
    if (!valid()) return;
    setBusy(true);
    try {
      await props.onCreate(name().trim(), description().trim());
    } finally {
      setBusy(false);
    }
  };
  return (
    <DialogFrame title={t("kanban.board.new")} onClose={props.onClose}>
      <form
        class="kanban-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field label={t("kanban.board.name")} required>
          <Input
            value={name()}
            maxlength={KANBAN_LIMITS.name}
            onValueChange={setName}
            ref={(element: HTMLInputElement) => requestAnimationFrame(() => element.focus())}
          />
        </Field>
        <Field label={t("kanban.board.description")}>
          <Textarea
            rows={3}
            value={description()}
            maxlength={KANBAN_LIMITS.description}
            onValueChange={setDescription}
          />
        </Field>
        <div class="kanban-dialog-actions">
          <Button type="button" variant="ghost" onClick={props.onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!valid()}>
            {t("kanban.board.create")}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

function SettingsDialog(props: {
  board: Kanban;
  boards: readonly Kanban[];
  agents: readonly KanbanAgent[];
  apply: KanbanViewProps["apply"];
  onClose: () => void;
  onDeleteBoard: () => void;
  onDeletePhase: (phaseId: string) => void;
}) {
  const { t } = useText();
  const board = () => props.board;
  const send = (change: KanbanChange) => void props.apply(change);
  const original: Kanban = structuredClone(props.board);
  const originalIndex = props.boards.findIndex((item) => item.id === props.board.id);
  const index = () => props.boards.findIndex((item) => item.id === props.board.id);
  const [reverting, setReverting] = createSignal(false);
  const revert = async () => {
    setReverting(true);
    const current = props.board;
    const changes: KanbanChange[] = [];
    if (
      current.name !== original.name ||
      current.description !== original.description ||
      current.agentId !== original.agentId ||
      current.currency !== original.currency
    )
      changes.push({
        kind: "kanban-update",
        kanbanId: original.id,
        name: original.name,
        description: original.description,
        agentId: original.agentId,
        currency: original.currency,
      });
    if (index() !== originalIndex) changes.push({ kind: "kanban-move", kanbanId: original.id, index: originalIndex });
    const keptPhases = new Set(original.phases.map((phase) => phase.id));
    for (const phase of current.phases)
      if (!keptPhases.has(phase.id)) changes.push({ kind: "phase-delete", phaseId: phase.id });
    original.phases.forEach((phase, index) => {
      const now = current.phases.find((item) => item.id === phase.id);
      if (now === undefined) return;
      if (now.name !== phase.name || now.tone !== phase.tone)
        changes.push({ kind: "phase-update", phaseId: phase.id, name: phase.name, tone: phase.tone });
      const position = current.phases
        .filter((item) => keptPhases.has(item.id))
        .findIndex((item) => item.id === phase.id);
      if (position !== index) changes.push({ kind: "phase-move", phaseId: phase.id, index });
    });
    try {
      for (const change of changes) await props.apply(change);
    } finally {
      props.onClose();
    }
  };
  return (
    <DialogFrame title={t("kanban.board.settingsTitle", { name: board().name })} onClose={props.onClose}>
      <div class="kanban-form">
        <Field label={t("kanban.board.name")}>
          <Input
            defaultValue={board().name}
            maxlength={KANBAN_LIMITS.name}
            onChange={(event) => {
              const next = event.currentTarget.value.trim();
              if (next !== "" && next !== board().name)
                send({ kind: "kanban-update", kanbanId: board().id, name: next });
            }}
          />
        </Field>
        <div class="kanban-row">
          <IconButton
            label={t("kanban.board.moveLeft", { name: board().name })}
            variant="ghost"
            disabled={index() <= 0}
            onClick={() => send({ kind: "kanban-move", kanbanId: board().id, index: index() - 1 })}
          >
            <ChevronLeft />
          </IconButton>
          <IconButton
            label={t("kanban.board.moveRight", { name: board().name })}
            variant="ghost"
            disabled={index() >= props.boards.length - 1}
            onClick={() => send({ kind: "kanban-move", kanbanId: board().id, index: index() + 1 })}
          >
            <ChevronRight />
          </IconButton>
          <span class="kanban-muted">
            {t("kanban.board.position", { number: index() + 1, total: props.boards.length })}
          </span>
        </div>
        <Field label={t("kanban.board.description")}>
          <Textarea
            rows={2}
            defaultValue={board().description}
            maxlength={KANBAN_LIMITS.description}
            onChange={(event) => {
              const next = event.currentTarget.value.trim();
              if (next !== board().description)
                send({ kind: "kanban-update", kanbanId: board().id, description: next });
            }}
          />
        </Field>
        <Field label={t("kanban.board.agent")}>
          <AgentSelect
            agents={props.agents}
            value={board().agentId ?? ""}
            noneLabel={t("kanban.board.agentNone")}
            label={t("kanban.board.agent")}
            onChange={(id) => {
              const next = id === "" ? null : id;
              if (next !== board().agentId) send({ kind: "kanban-update", kanbanId: board().id, agentId: next });
            }}
          />
        </Field>
        <Field label={t("kanban.board.currency")}>
          <NativeSelect
            value={board().currency}
            onChange={(event) => {
              if (event.currentTarget.value !== board().currency)
                send({ kind: "kanban-update", kanbanId: board().id, currency: event.currentTarget.value });
            }}
          >
            <For each={KANBAN_CURRENCIES}>{(code) => <option value={code}>{code}</option>}</For>
          </NativeSelect>
        </Field>
        <section class="kanban-section">
          <h3 class="kanban-section-title">{t("kanban.phases.title")}</h3>
          <For each={board().phases}>
            {(phase, index) => (
              <div class="kanban-row">
                <Input
                  size="sm"
                  aria-label={t("kanban.phase.name")}
                  defaultValue={phase.name}
                  maxlength={KANBAN_LIMITS.name}
                  onChange={(event) => {
                    const next = event.currentTarget.value.trim();
                    if (next !== "" && next !== phase.name)
                      send({ kind: "phase-update", phaseId: phase.id, name: next });
                  }}
                />
                <ToneSelect
                  value={phase.tone}
                  label={t("kanban.phase.tone", { name: phase.name })}
                  onChange={(tone) => send({ kind: "phase-update", phaseId: phase.id, tone })}
                />
                <IconButton
                  label={t("kanban.phase.moveLeft", { name: phase.name })}
                  variant="ghost"
                  disabled={index() === 0}
                  onClick={() => send({ kind: "phase-move", phaseId: phase.id, index: index() - 1 })}
                >
                  <ChevronLeft />
                </IconButton>
                <IconButton
                  label={t("kanban.phase.moveRight", { name: phase.name })}
                  variant="ghost"
                  disabled={index() === board().phases.length - 1}
                  onClick={() => send({ kind: "phase-move", phaseId: phase.id, index: index() + 1 })}
                >
                  <ChevronRight />
                </IconButton>
                <IconButton
                  label={t("kanban.phase.remove", { name: phase.name })}
                  variant="destructive-ghost"
                  disabled={board().phases.length <= 1}
                  onClick={() => props.onDeletePhase(phase.id)}
                >
                  <Trash2 />
                </IconButton>
              </div>
            )}
          </For>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={board().phases.length >= KANBAN_LIMITS.phases}
            onClick={() =>
              send({
                kind: "phase-create",
                kanbanId: board().id,
                name: uniqueName(
                  t("kanban.phase.newName"),
                  board().phases.map((phase) => phase.name),
                ),
              })
            }
          >
            <Plus />
            {t("kanban.phase.add")}
          </Button>
        </section>
        <div class="kanban-dialog-actions">
          <Button type="button" variant="destructive-ghost" onClick={props.onDeleteBoard}>
            <Trash2 />
            {t("kanban.board.delete")}
          </Button>
          <Button type="button" variant="ghost" disabled={reverting()} onClick={() => void revert()}>
            {t("kanban.board.cancel")}
          </Button>
          <Button type="button" disabled={reverting()} onClick={props.onClose}>
            {t("kanban.board.done")}
          </Button>
        </div>
      </div>
    </DialogFrame>
  );
}

const NEW_CUSTOMER = "__new__";

type CnpjState = "busy" | "found" | "notFound" | "failed" | null;

function CustomerFields(props: {
  draft: KanbanCustomerDraft;
  agents: readonly KanbanAgent[];
  onChange: (patch: Partial<KanbanCustomerDraft>) => void;
  onLookupCnpj: ((cnpj: string) => Promise<KanbanCnpjLookup>) | undefined;
}) {
  const { t } = useText();
  const [state, setState] = createSignal<CnpjState>(null);
  const [kind, setKind] = createSignal<KanbanTaxKind>(taxKindOf(props.draft.taxId));
  const digits = () => cnpjDigits(props.draft.taxId);
  const validDocument = () => (kind() === "cpf" ? isValidCpf(digits()) : isValidCnpj(digits()));
  const lookup = async () => {
    if (props.onLookupCnpj === undefined || kind() !== "cnpj" || !validDocument()) return;
    setState("busy");
    const result = await props.onLookupCnpj(digits());
    if (result.status !== "ok") {
      setState(result.status);
      return;
    }
    const { company } = result;
    props.onChange({
      ...(company.name === "" ? {} : { name: company.name }),
      ...(company.address === "" ? {} : { address: company.address }),
      ...(company.phone === "" ? {} : { phone: company.phone }),
      ...(company.email === "" ? {} : { contactEmail: company.email }),
    });
    setState("found");
  };
  return (
    <div class="kanban-contact-form">
      <Field label={t("kanban.card.customerName")}>
        <Input
          value={props.draft.name}
          maxlength={KANBAN_LIMITS.name}
          onValueChange={(name) => props.onChange({ name })}
        />
      </Field>
      <div class="kanban-row kanban-row-end">
        <Field label={t("kanban.card.taxKind")}>
          <NativeSelect
            value={kind()}
            onChange={(event) => {
              const next = event.currentTarget.value === "cpf" ? "cpf" : "cnpj";
              setKind(next);
              setState(null);
              props.onChange({ taxId: maskTaxId(props.draft.taxId, next) });
            }}
          >
            <option value="cnpj">{t("kanban.card.taxCnpj")}</option>
            <option value="cpf">{t("kanban.card.taxCpf")}</option>
          </NativeSelect>
        </Field>
        <Field label={t("kanban.card.taxId")}>
          <Input
            inputmode="numeric"
            value={props.draft.taxId}
            maxlength={20}
            onValueChange={(taxId) => {
              setState(null);
              props.onChange({ taxId: maskTaxId(taxId, kind()) });
            }}
          />
        </Field>
        <Show when={props.onLookupCnpj !== undefined && kind() === "cnpj"}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={state() === "busy" || !validDocument()}
            onClick={() => void lookup()}
          >
            {state() === "busy" ? t("kanban.cnpj.busy") : t("kanban.cnpj.button")}
          </Button>
        </Show>
      </div>
      <Show when={props.draft.taxId.trim() === "" && kind() === "cnpj"}>
        <p class="kanban-muted">{t("kanban.cnpj.missing")}</p>
      </Show>
      <Show when={props.draft.taxId.trim() !== "" && !validDocument()}>
        <p class="kanban-muted">
          {kind() === "cpf"
            ? t("kanban.cpf.invalid", { count: digits().length })
            : t("kanban.cnpj.invalid", { count: digits().length })}
        </p>
      </Show>
      <Show when={state() === "found"}>
        <p class="kanban-muted">{t("kanban.cnpj.found")}</p>
      </Show>
      <Show when={state() === "notFound"}>
        <p class="kanban-muted">{t("kanban.cnpj.notFound")}</p>
      </Show>
      <Show when={state() === "failed"}>
        <p class="kanban-muted">{t("kanban.cnpj.failed")}</p>
      </Show>
      <div class="kanban-grid">
        <Field label={t("kanban.card.contactName")}>
          <Input
            value={props.draft.contactName}
            maxlength={KANBAN_LIMITS.name}
            onValueChange={(contactName) => props.onChange({ contactName })}
          />
        </Field>
        <Field label={t("kanban.card.contactPhone")}>
          <Input
            inputmode="tel"
            value={props.draft.phone}
            maxlength={64}
            onValueChange={(phone) => props.onChange({ phone })}
          />
        </Field>
        <Field label={t("kanban.card.contactEmail")}>
          <Input
            inputmode="email"
            value={props.draft.contactEmail}
            maxlength={KANBAN_LIMITS.name}
            onValueChange={(contactEmail) => props.onChange({ contactEmail })}
          />
        </Field>
      </div>
      <Field label={t("kanban.card.address")}>
        <Input value={props.draft.address} maxlength={500} onValueChange={(address) => props.onChange({ address })} />
      </Field>
      <Field label={t("kanban.card.currency")}>
        <NativeSelect
          value={props.draft.currency}
          onChange={(event) => props.onChange({ currency: event.currentTarget.value })}
        >
          <For
            each={
              KANBAN_CURRENCIES.includes(props.draft.currency)
                ? KANBAN_CURRENCIES
                : [props.draft.currency, ...KANBAN_CURRENCIES]
            }
          >
            {(code) => <option value={code}>{code}</option>}
          </For>
        </NativeSelect>
      </Field>
      <Field label={t("kanban.card.owner")}>
        <AgentSelect
          agents={props.agents}
          value={props.draft.ownerAgentId}
          noneLabel={t("kanban.card.ownerNone")}
          label={t("kanban.card.owner")}
          onChange={(ownerAgentId) => props.onChange({ ownerAgentId })}
        />
      </Field>
    </div>
  );
}

interface StepDraft {
  text: string;
  done: boolean;
  dueAt: string;
  agentId: string;
}

const emptyDraft = (): KanbanCustomerDraft => ({
  id: null,
  revision: 0,
  name: "",
  contactName: "",
  contactEmail: "",
  phone: "",
  taxId: "",
  address: "",
  ownerAgentId: "",
  currency: "BRL",
});

const draftOf = (customer: KanbanCustomer): KanbanCustomerDraft => ({
  id: customer.id,
  revision: customer.revision,
  name: customer.name,
  contactName: customer.contactName,
  contactEmail: customer.contactEmail,
  phone: customer.phone,
  taxId: maskTaxId(customer.taxId, taxKindOf(customer.taxId)),
  address: customer.address,
  ownerAgentId: customer.ownerAgentId ?? "",
  currency: customer.currency,
});

const sameCustomer = (draft: KanbanCustomerDraft, customer: KanbanCustomer): boolean =>
  draft.name.trim() === customer.name &&
  draft.contactName.trim() === customer.contactName &&
  draft.contactEmail.trim() === customer.contactEmail &&
  draft.phone.trim() === customer.phone &&
  sameTaxId(draft.taxId, customer.taxId) &&
  draft.address.trim() === customer.address &&
  draft.ownerAgentId === (customer.ownerAgentId ?? "") &&
  draft.currency === customer.currency;

interface LinkDraft {
  kind: KanbanLinkKind;
  title: string;
  url: string;
}

const LINK_TAB_TEXT = {
  agenda: "kanban.links.agenda",
  conversation: "kanban.links.conversation",
  document: "kanban.links.document",
  other: "kanban.links.other",
} as const satisfies Record<KanbanLinkKind, AppTextKey>;

function TagPicker(props: {
  tags: readonly KanbanTag[];
  selected: readonly string[];
  onChange: (ids: readonly string[]) => void;
  onCreate: ((label: string) => Promise<string | null>) | undefined;
}) {
  const { t } = useText();
  const mount = useContext(KanbanPopupLayer);
  const [query, setQuery] = createSignal("");
  const labelOf = (id: string) => props.tags.find((tag) => tag.id === id)?.label ?? id;
  const needle = () => query().trim().toLowerCase();
  const found = () => props.tags.filter((tag) => needle() === "" || tag.label.toLowerCase().includes(needle()));
  const exact = () => props.tags.find((tag) => tag.label.toLowerCase() === needle());
  const toggle = (id: string) =>
    props.onChange(
      props.selected.includes(id) ? props.selected.filter((item) => item !== id) : [...props.selected, id],
    );
  const create = async () => {
    const label = query().trim();
    if (label === "" || props.onCreate === undefined) return;
    setQuery("");
    const id = await props.onCreate(label);
    if (id !== null && !props.selected.includes(id)) props.onChange([...props.selected, id]);
  };
  return (
    <ul class="crm-tag-row" aria-label={t("crm.tags.label")}>
      <For each={props.selected}>
        {(id) => (
          <li class="crm-tag-chip">
            {labelOf(id)}
            <IconButton
              variant="ghost"
              size="icon-xs"
              label={t("crm.tags.remove", { tag: labelOf(id) })}
              onClick={() => props.onChange(props.selected.filter((item) => item !== id))}
            >
              <X aria-hidden="true" />
            </IconButton>
          </li>
        )}
      </For>
      <li>
        <Popover.Root
          placement="bottom-start"
          gutter={4}
          onOpenChange={(open: boolean) => {
            if (!open) setQuery("");
          }}
        >
          <Popover.Trigger class={buttonVariants({ variant: "ghost", size: "xs" })}>
            <Plus aria-hidden="true" />
            {t("crm.tags.add")}
          </Popover.Trigger>
          <Popover.Portal mount={mount()}>
            <Popover.Content class="ui-popover-menu-surface crm-menu">
              <Input
                size="sm"
                aria-label={t("crm.tags.find")}
                placeholder={t("crm.tags.find")}
                value={query()}
                onValueChange={setQuery}
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  const match = exact();
                  if (match) toggle(match.id);
                  else void create();
                }}
              />
              <div class="crm-menu-options">
                <For each={found()}>
                  {(tag) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      class="crm-menu-option"
                      aria-pressed={props.selected.includes(tag.id) ? "true" : "false"}
                      onClick={() => toggle(tag.id)}
                    >
                      <span class="ui-menu-check" data-checked={props.selected.includes(tag.id) ? "" : undefined}>
                        <Show when={props.selected.includes(tag.id)}>
                          <Check aria-hidden="true" />
                        </Show>
                      </span>
                      {tag.label}
                    </Button>
                  )}
                </For>
                <Show when={needle() !== "" && !exact() && props.onCreate !== undefined}>
                  <Button variant="ghost" size="sm" class="crm-menu-option" onClick={() => void create()}>
                    <Plus aria-hidden="true" />
                    {t("crm.tags.create", { tag: query().trim() })}
                  </Button>
                </Show>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </li>
    </ul>
  );
}

function CardDialog(props: {
  board: Kanban;
  cardId: string | null;
  phaseId: string;
  customers: readonly KanbanCustomer[];
  tags: readonly KanbanTag[];
  onCreateTag: ((label: string) => Promise<string | null>) | undefined;
  agents: readonly KanbanAgent[];
  apply: KanbanViewProps["apply"];
  openUrl: ((url: string) => void) | undefined;
  onLookupCnpj: ((cnpj: string) => Promise<KanbanCnpjLookup>) | undefined;
  onSaveCustomer: ((draft: KanbanCustomerDraft) => Promise<string | null>) | undefined;
  onClose: () => void;
}) {
  const { t } = useText();
  const card = () => props.board.cards.find((item) => item.id === props.cardId);
  const [title, setTitle] = createSignal(card()?.title ?? "");
  const [number, setNumber] = createSignal(card()?.number ?? "");
  const [notes, setNotes] = createSignal(card()?.notes ?? "");
  const [phaseId, setPhaseId] = createSignal(card()?.phaseId ?? props.phaseId);
  const [tagIds, setTagIds] = createSignal<readonly string[]>(card()?.tagIds ?? []);
  const [customerId, setCustomerId] = createSignal(card()?.customerId ?? "");
  const [value, setValue] = createSignal(moneyInput(card()?.valueMinor ?? null));
  const [companyOpen, setCompanyOpen] = createSignal(false);
  const [draftEdited, setDraftEdited] = createSignal(false);
  const [startsOn, setStartsOn] = createSignal(card()?.startsOn ?? "");
  const [closesOn, setClosesOn] = createSignal(card()?.closesOn ?? "");
  const [steps, setSteps] = createSignal<readonly StepDraft[]>(
    (card()?.steps ?? []).map((step) => ({
      text: step.text,
      done: step.done,
      dueAt: step.dueAt ?? "",
      agentId: step.agentId ?? "",
    })),
  );
  const [newStep, setNewStep] = createSignal("");
  const [newStepAt, setNewStepAt] = createSignal("");
  const [newStepAgent, setNewStepAgent] = createSignal(props.board.agentId ?? "");
  const [links, setLinks] = createSignal<readonly LinkDraft[]>(
    (card()?.links ?? []).map((link) => ({ kind: link.kind, title: link.title, url: link.url })),
  );
  const [linkTab, setLinkTab] = createSignal<KanbanLinkKind>("agenda");
  const [linkTitle, setLinkTitle] = createSignal("");
  const [linkUrl, setLinkUrl] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const money = () => parseMoney(value());
  const customer = () => props.customers.find((item) => item.id === customerId());
  const [customerDraft, setCustomerDraft] = createSignal<KanbanCustomerDraft>(
    (() => {
      const found = props.customers.find((item) => item.id === card()?.customerId);
      return found === undefined ? emptyDraft() : draftOf(found);
    })(),
  );
  createEffect(
    () => customer(),
    (selected) => {
      if (selected === undefined) return;
      if (customerDraft().id !== selected.id || (!draftEdited() && customerDraft().revision !== selected.revision))
        setCustomerDraft(draftOf(selected));
    },
  );
  const choosingCustomer = (id: string) => {
    setCustomerId(id);
    setDraftEdited(false);
    const found = props.customers.find((item) => item.id === id);
    setCustomerDraft(found === undefined ? emptyDraft() : draftOf(found));
    setCompanyOpen(id === NEW_CUSTOMER);
  };
  const customerLabel = () => customer()?.name ?? card()?.customerName ?? "";
  const valid = () =>
    title().trim() !== "" &&
    money() !== undefined &&
    !busy() &&
    (customerId() !== NEW_CUSTOMER || customerDraft().name.trim() !== "");
  const addStep = () => {
    const text = newStep().trim();
    if (text === "") return;
    setSteps((current) => [...current, { text, done: false, dueAt: newStepAt(), agentId: newStepAgent() }]);
    setNewStep("");
    setNewStepAt("");
  };
  const addLink = () => {
    const url = linkUrl().trim();
    if (url === "") return;
    setLinks((current) => [...current, { kind: linkTab(), title: linkTitle().trim(), url }]);
    setLinkTitle("");
    setLinkUrl("");
  };
  const save = async () => {
    if (!valid()) return;
    setBusy(true);
    try {
      const existing = card();
      const pendingStep = newStep().trim();
      const pendingUrl = linkUrl().trim();
      const stepList =
        pendingStep === ""
          ? steps()
          : [...steps(), { text: pendingStep, done: false, dueAt: newStepAt(), agentId: newStepAgent() }];
      const linkList =
        pendingUrl === "" ? links() : [...links(), { kind: linkTab(), title: linkTitle().trim(), url: pendingUrl }];
      let linkedId: string | null = customerId() === "" ? null : customerId();
      let linkedName = "";
      if (customerId() !== "") {
        const draft = customerDraft();
        const original = customer();
        linkedName = draft.name.trim() || customerLabel();
        const changed = original === undefined || !sameCustomer(draft, original);
        if (changed && props.onSaveCustomer !== undefined) {
          linkedId = await props.onSaveCustomer(draft);
          if (linkedId === null) return;
        }
      }
      const details = {
        number: number().trim(),
        customerId: linkedId,
        customerName: linkedName,
        valueMinor: money() ?? null,
        startsOn: startsOn() === "" ? null : startsOn(),
        closesOn: closesOn() === "" ? null : closesOn(),
        steps: stepList.map((step) => ({
          text: step.text,
          done: step.done,
          dueAt: step.dueAt === "" ? null : step.dueAt,
          agentId: step.agentId === "" ? null : step.agentId,
        })),
        links: linkList.map((link) => ({ kind: link.kind, title: link.title, url: link.url })),
      };
      if (existing === undefined) {
        await props.apply({
          kind: "card-create",
          phaseId: phaseId(),
          title: title().trim(),
          notes: notes(),
          tagIds: [...tagIds()],
          ...details,
        });
      } else {
        await props.apply({
          kind: "card-update",
          cardId: existing.id,
          title: title().trim(),
          notes: notes(),
          tagIds: [...tagIds()],
          ...details,
        });
        if (existing.phaseId !== phaseId())
          await props.apply({
            kind: "card-move",
            cardId: existing.id,
            phaseId: phaseId(),
            index: props.board.cards.filter((item) => item.phaseId === phaseId()).length,
          });
      }
      props.onClose();
    } finally {
      setBusy(false);
    }
  };
  const visibleLinks = () => links().flatMap((link, index) => (link.kind === linkTab() ? [{ link, index }] : []));
  const countOf = (kind: KanbanLinkKind) => links().filter((link) => link.kind === kind).length;
  return (
    <DialogFrame
      wide
      title={card() === undefined ? t("kanban.card.new") : t("kanban.card.edit")}
      onClose={props.onClose}
    >
      <form
        class="kanban-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div class="kanban-pair">
          <Field label={t("kanban.card.number")}>
            <Input value={number()} maxlength={KANBAN_LIMITS.number} onValueChange={setNumber} />
          </Field>
          <Field label={t("kanban.card.title")} required>
            <Input
              value={title()}
              maxlength={KANBAN_LIMITS.name}
              onValueChange={setTitle}
              ref={(element: HTMLInputElement) => requestAnimationFrame(() => element.focus())}
            />
          </Field>
        </div>
        <div class="kanban-phase-chips">
          <For each={props.board.phases}>
            {(phase) => (
              <Button
                type="button"
                size="sm"
                variant={phaseId() === phase.id ? "secondary" : "ghost"}
                aria-pressed={phaseId() === phase.id ? "true" : "false"}
                onClick={() => setPhaseId(phase.id)}
              >
                {phase.name}
              </Button>
            )}
          </For>
        </div>
        <Field label={t("kanban.card.customer")}>
          <NativeSelect value={customerId()} onChange={(event) => choosingCustomer(event.currentTarget.value)}>
            <option value="">{t("kanban.card.customerNone")}</option>
            <Show when={props.onSaveCustomer !== undefined}>
              <option value={NEW_CUSTOMER}>{t("kanban.card.customerNew")}</option>
            </Show>
            <Show when={customerId() !== "" && customer() === undefined}>
              <option value={customerId()}>{t("kanban.card.customerMissing", { name: customerLabel() })}</option>
            </Show>
            <For each={props.customers}>{(item) => <option value={item.id}>{item.name}</option>}</For>
          </NativeSelect>
        </Field>
        <Show when={props.customers.length === 0 && props.onSaveCustomer === undefined}>
          <p class="kanban-muted">{t("kanban.card.customerHint")}</p>
        </Show>
        <Show when={customerId() !== ""}>
          <div class="kanban-company-summary">
            <span class="kanban-company-text">
              {[customerDraft().name, customerDraft().taxId, customerDraft().phone, customerDraft().contactEmail]
                .filter((part) => part.trim() !== "")
                .join(" · ")}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCompanyOpen((open) => !open)}>
              {companyOpen() ? <ChevronUp /> : <Pencil />}
              {companyOpen() ? t("kanban.card.companyHide") : t("kanban.card.companyEdit")}
            </Button>
          </div>
          <Show when={companyOpen()}>
            <CustomerFields
              draft={customerDraft()}
              agents={props.agents}
              onChange={(patch) => {
                setDraftEdited(true);
                setCustomerDraft((current) => ({ ...current, ...patch }));
              }}
              onLookupCnpj={props.onLookupCnpj}
            />
          </Show>
        </Show>
        <div class="kanban-grid">
          <Field label={t("kanban.card.value", { currency: props.board.currency })}>
            <Input
              inputmode="decimal"
              placeholder={t("kanban.card.valuePlaceholder")}
              value={value()}
              invalid={money() === undefined}
              onValueChange={setValue}
            />
          </Field>
          <Field label={t("kanban.card.startsOn")}>
            <Input type="date" value={startsOn()} onValueChange={setStartsOn} />
          </Field>
          <Field label={t("kanban.card.closesOn")}>
            <Input type="date" value={closesOn()} onValueChange={setClosesOn} />
          </Field>
        </div>
        <section class="kanban-section">
          <h3 class="kanban-section-title">
            {t("kanban.steps.title")}
            <Show when={steps().length > 0}>
              <span class="kanban-muted">
                {" · "}
                {t("kanban.steps.progress", {
                  done: steps().filter((step) => step.done).length,
                  total: steps().length,
                })}
              </span>
            </Show>
          </h3>
          <For each={steps()}>
            {(step, index) => (
              <div class="kanban-step">
                <Checkbox
                  aria-label={t("kanban.steps.done", { text: step.text })}
                  checked={step.done}
                  onChange={(event) => {
                    const done = event.currentTarget.checked;
                    setSteps((current) => current.map((item, at) => (at === index() ? { ...item, done } : item)));
                  }}
                />
                <span class="kanban-step-text" data-done={step.done ? "" : undefined}>
                  {step.text}
                </span>
                <AgentSelect
                  agents={props.agents}
                  value={step.agentId}
                  noneLabel={t("kanban.steps.onlyMe")}
                  label={t("kanban.steps.agent")}
                  onChange={(agentId) =>
                    setSteps((current) => current.map((item, at) => (at === index() ? { ...item, agentId } : item)))
                  }
                />
                <Input
                  size="sm"
                  type="datetime-local"
                  aria-label={t("kanban.steps.when")}
                  value={step.dueAt}
                  onValueChange={(dueAt) =>
                    setSteps((current) => current.map((item, at) => (at === index() ? { ...item, dueAt } : item)))
                  }
                />
                <IconButton
                  label={t("kanban.steps.remove", { text: step.text })}
                  variant="destructive-ghost"
                  onClick={() => setSteps((current) => current.filter((_, at) => at !== index()))}
                >
                  <Trash2 />
                </IconButton>
              </div>
            )}
          </For>
          <div class="kanban-step">
            <Input
              size="sm"
              aria-label={t("kanban.steps.add")}
              placeholder={t("kanban.steps.new")}
              maxlength={KANBAN_LIMITS.stepText}
              value={newStep()}
              onValueChange={setNewStep}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                addStep();
              }}
            />
            <AgentSelect
              agents={props.agents}
              value={newStepAgent()}
              noneLabel={t("kanban.steps.onlyMe")}
              label={t("kanban.steps.agent")}
              onChange={setNewStepAgent}
            />
            <Input
              size="sm"
              type="datetime-local"
              aria-label={t("kanban.steps.when")}
              value={newStepAt()}
              onValueChange={setNewStepAt}
            />
            <Button type="button" variant="outline" size="sm" disabled={newStep().trim() === ""} onClick={addStep}>
              <Plus />
              {t("kanban.steps.add")}
            </Button>
          </div>
        </section>
        <section class="kanban-section">
          <h3 class="kanban-section-title">{t("kanban.links.title")}</h3>
          <div class="kanban-link-tabs">
            <For each={KANBAN_LINK_KINDS}>
              {(kind) => (
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={linkTab() === kind ? "true" : "false"}
                  variant={linkTab() === kind ? "secondary" : "ghost"}
                  onClick={() => setLinkTab(kind)}
                >
                  {t(LINK_TAB_TEXT[kind])} {countOf(kind)}
                </Button>
              )}
            </For>
          </div>
          <For each={visibleLinks()} fallback={<p class="kanban-muted">{t("kanban.links.empty")}</p>}>
            {(entry) => (
              <div class="kanban-row">
                <Show
                  when={props.openUrl !== undefined && webUrl(entry.link.url) !== null}
                  fallback={<span class="kanban-step-text">{entry.link.title || entry.link.url}</span>}
                >
                  <Button
                    type="button"
                    variant="link"
                    class="kanban-link-open"
                    onClick={() => {
                      const url = webUrl(entry.link.url);
                      if (url !== null) props.openUrl?.(url);
                    }}
                  >
                    {entry.link.title || entry.link.url}
                  </Button>
                </Show>
                <IconButton
                  label={t("kanban.links.remove", { title: entry.link.title || entry.link.url })}
                  variant="destructive-ghost"
                  onClick={() => setLinks((current) => current.filter((_, at) => at !== entry.index))}
                >
                  <Trash2 />
                </IconButton>
              </div>
            )}
          </For>
          <div class="kanban-row">
            <Input
              size="sm"
              aria-label={t("kanban.links.titleField")}
              placeholder={t("kanban.links.titleField")}
              maxlength={KANBAN_LIMITS.name}
              value={linkTitle()}
              onValueChange={setLinkTitle}
            />
            <Input
              size="sm"
              aria-label={t("kanban.links.url")}
              placeholder={t("kanban.links.url")}
              maxlength={KANBAN_LIMITS.url}
              value={linkUrl()}
              onValueChange={setLinkUrl}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                addLink();
              }}
            />
            <Button type="button" variant="outline" size="sm" disabled={linkUrl().trim() === ""} onClick={addLink}>
              <Plus />
              {t("kanban.links.add")}
            </Button>
          </div>
        </section>
        <Field label={t("kanban.card.notes")}>
          <Textarea rows={5} value={notes()} maxlength={KANBAN_LIMITS.notes} onValueChange={setNotes} />
        </Field>
        <TagPicker tags={props.tags} selected={tagIds()} onChange={setTagIds} onCreate={props.onCreateTag} />
        <div class="kanban-dialog-actions">
          <Show when={card()}>
            {(existing) => (
              <Button
                type="button"
                variant="destructive-ghost"
                onClick={() => {
                  void props.apply({ kind: "card-delete", cardId: existing().id });
                  props.onClose();
                }}
              >
                <Trash2 />
                {t("kanban.card.delete")}
              </Button>
            )}
          </Show>
          <Button type="button" variant="ghost" onClick={props.onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!valid()}>
            {card() === undefined ? t("kanban.card.create") : t("kanban.card.save")}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

function DeletePhaseDialog(props: {
  board: Kanban;
  phaseId: string;
  apply: KanbanViewProps["apply"];
  onClose: () => void;
}) {
  const { t } = useText();
  const phase = () => props.board.phases.find((item) => item.id === props.phaseId);
  const others = () => props.board.phases.filter((item) => item.id !== props.phaseId);
  const cards = () => props.board.cards.filter((item) => item.phaseId === props.phaseId).length;
  const [moveTo, setMoveTo] = createSignal(others()[0]?.id ?? "");
  return (
    <ConfirmDialog
      open
      title={t("kanban.phase.removeTitle", { name: phase()?.name ?? "" })}
      confirmLabel={t("kanban.phase.removeConfirm")}
      onCancel={props.onClose}
      onConfirm={async () => {
        await props.apply({
          kind: "phase-delete",
          phaseId: props.phaseId,
          ...(cards() > 0 ? { moveCardsTo: moveTo() } : {}),
        });
        props.onClose();
      }}
    >
      <Show when={cards() > 0}>
        <Field label={t("kanban.phase.removeMove")}>
          <NativeSelect value={moveTo()} onChange={(event) => setMoveTo(event.currentTarget.value)}>
            <For each={others()}>{(other) => <option value={other.id}>{other.name}</option>}</For>
          </NativeSelect>
        </Field>
      </Show>
    </ConfirmDialog>
  );
}

function Column(props: {
  board: Kanban;
  phaseId: string;
  dragging: string | null;
  target: DropTarget | null;
  onDragStart: (cardId: string) => void;
  onDragEnd: () => void;
  onTarget: (target: DropTarget | null) => void;
  onDrop: (phaseId: string, index: number) => void;
  onOpenCard: (cardId: string) => void;
  onAddCard: (phaseId: string) => void;
  tags: readonly KanbanTag[];
  customers: readonly KanbanCustomer[];
}) {
  const { t } = useText();
  const phase = () => props.board.phases.find((item) => item.id === props.phaseId);
  const cards = createMemo(() => props.board.cards.filter((card) => card.phaseId === props.phaseId));
  const total = () => cards().reduce((sum, card) => sum + (card.valueMinor ?? 0), 0);
  const tagOf = (tagId: string) => props.tags.find((tag) => tag.id === tagId);
  const customerOf = (card: Kanban["cards"][number]) =>
    props.customers.find((item) => item.id === card.customerId)?.name ?? card.customerName;
  const hovering = () => props.target?.phaseId === props.phaseId;
  return (
    <section class="kanban-column" data-hover={hovering() ? "" : undefined}>
      <header class="kanban-column-head">
        <Badge variant="secondary" class="kanban-tone" data-tone={`tone-${phase()?.tone ?? "gray"}`}>
          {phase()?.name}
        </Badge>
        <span class="kanban-count">
          {cards().length}
          <Show when={total() > 0}>
            {" · "}
            {formatMoney(total(), props.board.currency)}
          </Show>
        </span>
        <IconButton label={t("kanban.card.add")} variant="ghost" onClick={() => props.onAddCard(props.phaseId)}>
          <Plus />
        </IconButton>
      </header>
      <fieldset
        class="kanban-cards"
        aria-label={phase()?.name}
        onDragOver={(event) => {
          if (props.dragging === null) return;
          event.preventDefault();
          props.onTarget({
            phaseId: props.phaseId,
            index: dropIndex(event.currentTarget, event.clientY, props.dragging),
          });
        }}
        onDragLeave={(event) => {
          const next = event.relatedTarget;
          if (!(next instanceof Node) || !event.currentTarget.contains(next)) props.onTarget(null);
        }}
        onDrop={(event) => {
          if (props.dragging === null) return;
          event.preventDefault();
          props.onDrop(props.phaseId, dropIndex(event.currentTarget, event.clientY, props.dragging));
        }}
      >
        <For each={cards()} fallback={<p class="kanban-muted kanban-empty-column">{t("kanban.phase.empty")}</p>}>
          {(card, index) => (
            <>
              <Show when={hovering() && props.target?.index === index()}>
                <div class="kanban-drop-line" />
              </Show>
              <Button
                type="button"
                variant="ghost"
                class="kanban-card"
                draggable="true"
                data-card-id={card.id}
                data-dragging={props.dragging === card.id ? "" : undefined}
                onDragStart={(event) => {
                  event.dataTransfer?.setData("text/plain", card.id);
                  props.onDragStart(card.id);
                }}
                onDragEnd={props.onDragEnd}
                onClick={() => props.onOpenCard(card.id)}
              >
                <span class="kanban-card-title">
                  <Show when={card.number !== ""}>
                    <strong class="kanban-card-number">{card.number}</strong>{" "}
                  </Show>
                  {card.title}
                </span>
                <Show when={customerOf(card) !== "" || card.valueMinor !== null || card.closesOn !== null}>
                  <span class="kanban-card-meta">
                    <Show when={customerOf(card) !== ""}>
                      <span>{customerOf(card)}</span>
                    </Show>
                    <Show when={card.valueMinor !== null}>
                      <span>{formatMoney(card.valueMinor ?? 0, props.board.currency)}</span>
                    </Show>
                    <Show when={card.closesOn}>
                      {(date) => <span>{t("kanban.card.closes", { date: date() })}</span>}
                    </Show>
                  </span>
                </Show>
                <Show when={card.tagIds.length > 0}>
                  <span class="kanban-card-tags">
                    <For each={card.tagIds}>
                      {(tagId) => (
                        <Show when={tagOf(tagId)}>{(tag) => <Badge variant="secondary">{tag().label}</Badge>}</Show>
                      )}
                    </For>
                  </span>
                </Show>
              </Button>
            </>
          )}
        </For>
        <Show when={hovering() && props.target !== null && props.target.index >= cards().length && cards().length > 0}>
          <div class="kanban-drop-line" />
        </Show>
      </fieldset>
    </section>
  );
}

export function KanbanView(props: KanbanViewProps) {
  const { t } = useText();
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [dialog, setDialog] = createSignal<DialogState | null>(null);
  const [dragging, setDragging] = createSignal<string | null>(null);
  const [target, setTarget] = createSignal<DropTarget | null>(null);
  const boards = () => props.data?.kanbans ?? [];
  const board = createMemo(() => boards().find((item) => item.id === selectedId()) ?? boards()[0]);
  const endDrag = () => {
    setDragging(null);
    setTarget(null);
  };
  const createBoard = async (name: string, description: string) => {
    const result = await props.apply({
      kind: "kanban-create",
      name,
      ...(description === "" ? {} : { description }),
      phases: KANBAN_DEFAULT_PHASE_TEXT.map((key) => t(key)),
    });
    if (result?.id) {
      setSelectedId(result.id);
      setDialog({ kind: "settings" });
    } else {
      setDialog(null);
    }
  };
  const drop = (phaseId: string, index: number) => {
    const cardId = dragging();
    endDrag();
    if (cardId !== null) void props.apply({ kind: "card-move", cardId, phaseId, index });
  };
  return (
    <div class="kanban-view">
      <header class="kanban-toolbar">
        <nav class="kanban-tabs" aria-label={t("kanban.tabs.label")}>
          <For each={boards()}>
            {(item) => (
              <Button
                type="button"
                size="sm"
                variant={board()?.id === item.id ? "secondary" : "ghost"}
                aria-current={board()?.id === item.id ? "page" : undefined}
                onClick={() => setSelectedId(item.id)}
              >
                {item.name}
              </Button>
            )}
          </For>
        </nav>
        <div class="kanban-toolbar-actions">
          <Show when={board()}>
            <IconButton
              label={t("kanban.board.settings")}
              variant="ghost"
              onClick={() => setDialog({ kind: "settings" })}
            >
              <Settings />
            </IconButton>
          </Show>
          <Button
            type="button"
            size="sm"
            disabled={boards().length >= KANBAN_LIMITS.kanbans}
            onClick={() => setDialog({ kind: "new-board" })}
          >
            <Plus />
            {t("kanban.board.new")}
          </Button>
        </div>
      </header>
      <Show
        when={board()}
        fallback={
          <Show when={props.data}>
            <div class="kanban-empty">
              <h2 class="kanban-empty-title">{t("kanban.empty.title")}</h2>
              <p class="kanban-muted">{t("kanban.empty.body")}</p>
              <Button type="button" onClick={() => setDialog({ kind: "new-board" })}>
                <Plus />
                {t("kanban.board.new")}
              </Button>
            </div>
          </Show>
        }
      >
        {(current) => (
          <div class="kanban-columns">
            <For each={current().phases}>
              {(phase) => (
                <Column
                  board={current()}
                  phaseId={phase.id}
                  dragging={dragging()}
                  target={target()}
                  onDragStart={setDragging}
                  onDragEnd={endDrag}
                  onTarget={setTarget}
                  onDrop={drop}
                  onOpenCard={(cardId) => setDialog({ kind: "card", cardId, phaseId: phase.id })}
                  onAddCard={(phaseId) => setDialog({ kind: "card", cardId: null, phaseId })}
                  tags={props.tags ?? []}
                  customers={props.customers ?? []}
                />
              )}
            </For>
          </div>
        )}
      </Show>
      <Show when={dialog()}>
        {(state) => (
          <>
            <Show when={state().kind === "new-board"}>
              <NewBoardDialog onClose={() => setDialog(null)} onCreate={createBoard} />
            </Show>
            <Show when={board()}>
              {(current) => (
                <>
                  <Show when={state().kind === "settings"}>
                    <SettingsDialog
                      board={current()}
                      boards={boards()}
                      agents={props.agents}
                      apply={props.apply}
                      onClose={() => setDialog(null)}
                      onDeleteBoard={() => setDialog({ kind: "delete-board" })}
                      onDeletePhase={(phaseId) => setDialog({ kind: "delete-phase", phaseId })}
                    />
                  </Show>
                  <Show when={state().kind === "delete-board"}>
                    <ConfirmDialog
                      open
                      title={t("kanban.board.deleteTitle", { name: current().name })}
                      description={t("kanban.board.deleteBody", { count: current().cards.length })}
                      confirmLabel={t("kanban.board.delete")}
                      onCancel={() => setDialog(null)}
                      onConfirm={async () => {
                        await props.apply({ kind: "kanban-delete", kanbanId: current().id });
                        setSelectedId(null);
                        setDialog(null);
                      }}
                    />
                  </Show>
                  <Show when={dialogCard(state())}>
                    {(card) => (
                      <CardDialog
                        board={current()}
                        cardId={card().cardId}
                        phaseId={card().phaseId}
                        customers={props.customers ?? []}
                        tags={props.tags ?? []}
                        onCreateTag={props.onCreateTag}
                        agents={props.agents}
                        openUrl={props.openUrl}
                        onLookupCnpj={props.onLookupCnpj}
                        onSaveCustomer={props.onSaveCustomer}
                        apply={props.apply}
                        onClose={() => setDialog(null)}
                      />
                    )}
                  </Show>
                  <Show when={dialogPhase(state())}>
                    {(phaseId) => (
                      <DeletePhaseDialog
                        board={current()}
                        phaseId={phaseId()}
                        apply={props.apply}
                        onClose={() => setDialog({ kind: "settings" })}
                      />
                    )}
                  </Show>
                </>
              )}
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}

function dialogCard(state: DialogState): { cardId: string | null; phaseId: string } | undefined {
  return state.kind === "card" ? { cardId: state.cardId, phaseId: state.phaseId } : undefined;
}

function dialogPhase(state: DialogState): string | undefined {
  return state.kind === "delete-phase" ? state.phaseId : undefined;
}
