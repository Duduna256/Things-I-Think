// The Money page's sums: the month's cards, the statement with its running balance, and the
// month picker's arithmetic. Everything works on LedgerEntry rows with their lines, so both
// back ends get the same numbers. Pure (relative imports only), so it's unit-tested.

import { formatMonth } from "../time";
import type { LedgerEntry, LedgerLine } from "../types";
import { accountName, EXPENSE_CODES, FROM_CODES, KIND_LABEL, MONEY_CODES, MONEY_IN_CODE } from "./chart";

// ---------- Months ----------

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const FIRST_MONTH = "2020-01";

export const monthOf = (date: string) => date.slice(0, 7);

// Why a ?month= value was dropped: it hasn't happened yet, or it isn't a month we can show.
export type MonthRefused = "future" | "invalid" | null;

// The ?month= value: this month unless a real, past-or-present month was asked for.
// `refused` says why the asked-for month was dropped, or null when it was used.
export function parseMonthParam(raw: unknown, thisMonth: string): { month: string; refused: MonthRefused } {
  if (raw === undefined || raw === null || raw === "") return { month: thisMonth, refused: null };
  if (typeof raw !== "string" || !MONTH.test(raw) || raw < FIRST_MONTH) return { month: thisMonth, refused: "invalid" };
  if (raw > thisMonth) return { month: thisMonth, refused: "future" };
  return { month: raw, refused: null };
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
}

// First and last day of the month, inclusive.
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

// This month and the ones before it, newest first, for the picker.
export function recentMonths(thisMonth: string, count = 24): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(thisMonth, -i));
}

export const monthLabel = (month: string) => formatMonth(`${month}-01`);

// ---------- Sums ----------

const inMonth = (e: LedgerEntry, month: string) => monthOf(e.occurredOn) === month;
const sum = (lines: LedgerLine[], pick: (l: LedgerLine) => number) => lines.reduce((s, l) => s + pick(l), 0);
const onCodes = (lines: LedgerLine[], codes: readonly string[]) => lines.filter(l => codes.includes(l.code));

// Debits less credits on these accounts over the entries given: the balance of an asset or
// expense account. For an income or equity account the sign is the other way, so use
// creditBalance.
export function balanceOf(entries: LedgerEntry[], codes: readonly string[], upTo?: string): number {
  let total = 0;
  for (const e of entries) {
    if (upTo && e.occurredOn > upTo) continue;
    total += sum(onCodes(e.lines, codes), l => l.debit - l.credit);
  }
  return total;
}

export function creditBalance(entries: LedgerEntry[], codes: readonly string[], upTo?: string): number {
  return 0 - balanceOf(entries, codes, upTo) || 0; // never -0
}

export interface Summary {
  earned: number; // service income (4000) this month
  receivedCash: number; // into cash in hand (1000) from customers, less any cash refunds
  receivedOnline: number; // into held by reClain (1200) from customers, less any online refunds
  fees: number; // reClain fees (5000)
  spent: number; // the owner's spending (5100 to 5900)
  moneyIn: number; // money the owner put in (3000)
  net: number; // earned less fees and spending
  held: number; // what reClain holds at the end of the month (the balance of 1200)
}

// The cards at the top of the Money page.
export function summarise(entries: LedgerEntry[], month: string): Summary {
  const these = entries.filter(e => inMonth(e, month));
  const customers = these.filter(e => e.kind === "receipt" || e.kind === "refund");
  const earned = creditBalance(these, ["4000"]);
  const receivedCash = balanceOf(customers, ["1000"]);
  const receivedOnline = balanceOf(customers, ["1200"]);
  const fees = balanceOf(these, ["5000"]);
  const spent = balanceOf(these, EXPENSE_CODES);
  const moneyIn = creditBalance(these, [MONEY_IN_CODE]);
  const held = balanceOf(entries, ["1200"], monthRange(month).to);
  return { earned, receivedCash, receivedOnline, fees, spent, moneyIn, net: earned - fees - spent, held };
}

// ---------- The statement ----------

export interface StatementRow {
  id: string;
  date: string; // YYYY-MM-DD
  kind: LedgerEntry["kind"];
  what: string; // the short label: "Received", "Spent: supplies"
  note: string; // the memo, with the amount for rows that move no money
  in: number; // into cash, mobile money or held by reClain
  out: number; // out of them
  balance: number; // cash + mobile money + held by reClain after this row
}

export interface Statement {
  month: string;
  opening: number; // the money accounts at the start of the month
  rows: StatementRow[];
  closing: number;
  totalIn: number;
  totalOut: number;
}

// Oldest first; same day in the order they were written.
export function sortEntries(entries: LedgerEntry[]): LedgerEntry[] {
  return [...entries].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

const fromName = (lines: LedgerLine[]): string => {
  const from = lines.find(l => l.code === FROM_CODES.cash || l.code === FROM_CODES.momo);
  return from ? (from.code === FROM_CODES.cash ? "cash" : "mobile money") : "";
};

// A short label and a note for each entry, in plain words. `amount` is the entry's size.
export function describeEntry(e: LedgerEntry): { what: string; note: string } {
  const amount = sum(e.lines, l => l.debit);
  const memo = e.memo.trim();
  switch (e.kind) {
    case "income":
      return { what: KIND_LABEL.income, note: `${memo || "Service income"}: ${ugxPlain(amount)} earned, owed by the customer until it's paid.` };
    case "receipt": {
      const online = e.lines.some(l => l.code === "1200" && l.debit > 0);
      return { what: online ? "Received online" : "Received in cash", note: online ? `${memo}, held by reClain until your payout.` : memo };
    }
    case "fee":
      return { what: KIND_LABEL.fee, note: memo };
    case "refund":
      return { what: KIND_LABEL.refund, note: memo };
    case "payout":
      return { what: KIND_LABEL.payout, note: `${memo}${e.reference ? ` (ref ${e.reference})` : ""}. ${ugxPlain(amount)} moved from held by reClain to mobile money.` };
    case "money_in":
      return { what: KIND_LABEL.money_in, note: [memo, fromName(e.lines) && `into ${fromName(e.lines)}`].filter(Boolean).join(", ") };
    case "wage":
    case "supplier":
    case "expense": {
      const expense = e.lines.find(l => l.debit > 0 && (EXPENSE_CODES as readonly string[]).includes(l.code));
      const label = expense ? accountName(expense.code) : KIND_LABEL[e.kind];
      return { what: `Spent: ${label.toLowerCase()}`, note: [memo, fromName(e.lines) && `paid from ${fromName(e.lines)}`].filter(Boolean).join(", ") };
    }
  }
}

// "UGX 40,000" without importing the formatter (keeps this file pure).
function ugxPlain(amount: number): string {
  return "UGX " + Math.round(amount).toLocaleString("en-US");
}

// The month's statement: every entry with what came in and went out of the money accounts
// (cash, mobile money, held by reClain) and the running balance after each. Rows that move no
// money (earned, still owed) and rows that only move it between the owner's own money accounts
// (a payout: held by reClain becomes mobile money) show 0 in and out and carry the amount in
// their note, so the totals mean money that entered or left the business.
export function statement(entries: LedgerEntry[], month: string): Statement {
  const { from } = monthRange(month);
  const opening = balanceOf(
    entries.filter(e => e.occurredOn < from),
    MONEY_CODES,
  );
  let balance = opening;
  let totalIn = 0;
  let totalOut = 0;
  const rows: StatementRow[] = sortEntries(entries.filter(e => inMonth(e, month))).map(e => {
    const money = onCodes(e.lines, MONEY_CODES);
    const moneyIn = sum(money, l => l.debit);
    const moneyOut = sum(money, l => l.credit);
    const transfer = moneyIn > 0 && moneyIn === moneyOut; // between the owner's own money accounts
    const inn = transfer ? 0 : moneyIn;
    const out = transfer ? 0 : moneyOut;
    balance += inn - out;
    totalIn += inn;
    totalOut += out;
    const { what, note } = describeEntry(e);
    return { id: e.id, date: e.occurredOn, kind: e.kind, what, note, in: inn, out, balance };
  });
  return { month, opening, rows, closing: balance, totalIn, totalOut };
}
