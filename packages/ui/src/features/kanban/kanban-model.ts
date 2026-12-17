import type { KanbanTone } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";
import type { VariantProps } from "class-variance-authority";
import type { badgeVariants } from "../../badge";
import type { CrmAgent } from "../crm/crm-model";

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

export const KANBAN_TONE_BADGE = {
  gray: "secondary",
  blue: "info-light",
  green: "success-light",
  yellow: "warning-light",
  orange: "warning-outline",
  red: "destructive-light",
  purple: "primary-light",
  pink: "primary-outline",
} as const satisfies Record<KanbanTone, BadgeVariant>;

export const KANBAN_TONE_TEXT = {
  gray: "kanban.tone.gray",
  blue: "kanban.tone.blue",
  green: "kanban.tone.green",
  yellow: "kanban.tone.yellow",
  orange: "kanban.tone.orange",
  red: "kanban.tone.red",
  purple: "kanban.tone.purple",
  pink: "kanban.tone.pink",
} as const satisfies Record<KanbanTone, AppTextKey>;

export const KANBAN_DEFAULT_PHASE_TEXT = [
  "kanban.phase.default.lead",
  "kanban.phase.default.contact",
  "kanban.phase.default.proposal",
  "kanban.phase.default.won",
  "kanban.phase.default.lost",
] as const satisfies readonly AppTextKey[];

export type KanbanAgent = CrmAgent;

export function uniqueName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let number = 2; ; number += 1) {
    const candidate = `${base} ${number}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

export function dropIndex(list: HTMLElement, clientY: number, skipCardId: string | null): number {
  const items = [...list.querySelectorAll<HTMLElement>("[data-card-id]")].filter(
    (item) => item.dataset.cardId !== skipCardId,
  );
  const before = items.findIndex((item) => {
    const box = item.getBoundingClientRect();
    return clientY < box.top + box.height / 2;
  });
  return before === -1 ? items.length : before;
}

export interface KanbanCustomer {
  id: string;
  name: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  taxId: string;
  address: string;
  ownerAgentId: string | null;
  currency: string;
  revision: number;
}

export interface KanbanTag {
  id: string;
  label: string;
}

export const KANBAN_CURRENCIES: readonly string[] = ["BRL", "USD"];

export function parseMoney(input: string): number | null | undefined {
  const cleaned = input.replace(/[^\d.,]/g, "");
  if (cleaned === "") return null;
  const normalized = cleaned.includes(",") ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value * 100);
}

export function moneyInput(minor: number | null): string {
  if (minor === null) return "";
  return (minor / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatMoney(minor: number, currency: string): string {
  try {
    return (minor / 100).toLocaleString("pt-BR", { style: "currency", currency });
  } catch {
    return `${currency} ${moneyInput(minor)}`;
  }
}

export function webUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export function cnpjDigits(taxId: string): string {
  return taxId.replace(/\D/g, "");
}

export function isValidCnpj(digits: string): boolean {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  const check = (length: number): number => {
    let sum = 0;
    let weight = length - 7;
    for (let index = 0; index < length; index += 1) {
      sum += Number(digits[index]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(digits[12]) && check(13) === Number(digits[13]);
}

export interface KanbanCustomerDraft {
  id: string | null;
  revision: number;
  name: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  taxId: string;
  address: string;
  ownerAgentId: string;
  currency: string;
}

export interface KanbanCompany {
  name: string;
  address: string;
  phone: string;
  email: string;
}

export type KanbanCnpjLookup = { status: "ok"; company: KanbanCompany } | { status: "notFound" | "failed" };

export type KanbanTaxKind = "cpf" | "cnpj";

export function taxKindOf(taxId: string): KanbanTaxKind {
  const length = cnpjDigits(taxId).length;
  return length > 0 && length <= 11 ? "cpf" : "cnpj";
}

export function maskTaxId(value: string, kind: KanbanTaxKind): string {
  const digits = cnpjDigits(value).slice(0, kind === "cpf" ? 11 : 14);
  const pattern = kind === "cpf" ? "###.###.###-##" : "##.###.###/####-##";
  let result = "";
  let at = 0;
  for (const char of pattern) {
    if (at >= digits.length) break;
    if (char === "#") {
      result += digits[at];
      at += 1;
    } else result += char;
  }
  return result;
}

export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  const check = (length: number): number => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) sum += Number(digits[index]) * (length + 1 - index);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

export function sameTaxId(left: string, right: string): boolean {
  const plain = /^[\d.\-/\s]*$/;
  return plain.test(left) && plain.test(right) ? cnpjDigits(left) === cnpjDigits(right) : left.trim() === right.trim();
}
