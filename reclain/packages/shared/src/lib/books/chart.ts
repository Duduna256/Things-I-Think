// The chart of accounts every business gets, exactly as ensure_ledger() creates it in the
// database (migration 12). Pure (relative imports only), so it's unit-tested.

import type { AccountType, EntryKind } from "../types";

export type AccountCode = "1000" | "1010" | "1100" | "1200" | "3000" | "4000" | "5000" | "5100" | "5200" | "5300" | "5400" | "5900";

export interface ChartAccount {
  code: AccountCode;
  name: string;
  type: AccountType;
}

// In the order ensure_ledger() inserts them.
export const CHART: readonly ChartAccount[] = [
  { code: "1000", name: "Cash in hand", type: "asset" },
  { code: "1010", name: "Mobile money", type: "asset" },
  { code: "1100", name: "Owed by customers", type: "asset" },
  { code: "1200", name: "Held by reClain", type: "asset" },
  { code: "3000", name: "Owner's money in", type: "equity" },
  { code: "4000", name: "Service income", type: "income" },
  { code: "5000", name: "reClain fee", type: "expense" },
  { code: "5100", name: "Wages", type: "expense" },
  { code: "5200", name: "Supplies and materials", type: "expense" },
  { code: "5300", name: "Transport", type: "expense" },
  { code: "5400", name: "Rent and utilities", type: "expense" },
  { code: "5900", name: "Other expenses", type: "expense" },
];

export const ACCOUNT: Record<AccountCode, ChartAccount> = Object.fromEntries(CHART.map(a => [a.code, a])) as Record<AccountCode, ChartAccount>;

export const isAccountCode = (code: string): code is AccountCode => code in ACCOUNT;

export function accountName(code: string): string {
  return isAccountCode(code) ? ACCOUNT[code].name : `Account ${code}`;
}

// The money accounts: what the statement's running balance covers.
export const MONEY_CODES: readonly AccountCode[] = ["1000", "1010", "1200"];
// Where spending comes from. "cash" and "momo" are the form's words for them.
export const FROM_CODES = { cash: "1000", momo: "1010" } as const;
export type FromKey = keyof typeof FROM_CODES;
export const FROM_LABEL: Record<FromKey, string> = { cash: "Cash", momo: "Mobile money" };
// The expense accounts an owner records against (the reClain fee posts itself).
export const EXPENSE_CODES = ["5100", "5200", "5300", "5400", "5900"] as const satisfies readonly AccountCode[];
// What the "what for" picker offers: spending, or money the owner put in.
export const SPEND_CODES = [...EXPENSE_CODES, "3000"] as const satisfies readonly AccountCode[];
export type SpendCode = (typeof SPEND_CODES)[number];
export const MONEY_IN_CODE: AccountCode = "3000";

// The picker's wording for each choice.
export const SPEND_LABEL: Record<SpendCode, string> = {
  "5100": "Wages",
  "5200": "Supplies and materials",
  "5300": "Transport",
  "5400": "Rent and utilities",
  "5900": "Something else",
  "3000": "Money I put in",
};

// The entry kind record_spend() gives each account.
export function spendKind(code: string): EntryKind | null {
  if (code === MONEY_IN_CODE) return "money_in";
  if (code === "5100") return "wage";
  if (code === "5200") return "supplier";
  if ((EXPENSE_CODES as readonly string[]).includes(code)) return "expense";
  return null;
}

export const KIND_LABEL: Record<EntryKind, string> = {
  income: "Earned",
  receipt: "Received",
  fee: "reClain fee",
  refund: "Refund",
  payout: "Payout from reClain",
  expense: "Spent",
  wage: "Wages",
  supplier: "Supplies",
  money_in: "Money put in",
};
