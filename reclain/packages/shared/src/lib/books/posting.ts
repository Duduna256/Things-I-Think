// How entries are posted: the same lines, in the same order, as the database functions in
// migration 12 (post_booking_entries, record_spend, admin_record_payout). The demo back end
// posts through these so it behaves like the database; the tests pin the rules down.
// Pure (relative imports only).

import { addDays } from "../time";
import type { Booking, EntryKind, SpendInput } from "../types";
import { ACCOUNT, FROM_CODES, MONEY_IN_CODE, isAccountCode, spendKind } from "./chart";

// app_settings.platform_fee_percent, as the migration seeds it.
export const PLATFORM_FEE_PERCENT = 10;
// record_spend() refuses more than this in one go, and dates older than this many days.
export const SPEND_MAX = 100_000_000;
export const SPEND_DAYS_BACK = 366;
export const MEMO_MAX = 200;
export const REFERENCE_MAX = 80;

export interface PostingLine {
  code: string;
  debit: number;
  credit: number;
}

// One entry waiting to be written: the same shape post_entry() takes.
export interface Posting {
  kind: EntryKind;
  memo: string;
  reference: string | null;
  lines: PostingLine[];
}

const debit = (code: string, amount: number): PostingLine => ({ code, debit: amount, credit: 0 });
const credit = (code: string, amount: number): PostingLine => ({ code, debit: 0, credit: amount });

// round(total * pct / 100.0) in Postgres: numeric rounding, halves go up. Whole numbers only,
// so 12,345 at 10% is 1,235 (1234.5 rounds up), never 1,234.
export function feeFor(total: number, percent: number = PLATFORM_FEE_PERCENT): number {
  const scaled = total * percent; // an integer: shillings times a whole percent
  if (scaled <= 0) return 0;
  return Math.floor((scaled + 50) / 100);
}

export function isBalanced(lines: PostingLine[]): boolean {
  const debits = lines.reduce((s, l) => s + l.debit, 0);
  const credits = lines.reduce((s, l) => s + l.credit, 0);
  return debits === credits && debits > 0 && lines.every(l => l.debit >= 0 && l.credit >= 0 && (l.debit === 0 || l.credit === 0));
}

export const isOnline = (method: Booking["paymentMethod"]) => method !== "cash";

export type BookingLike = Pick<Booking, "ref" | "total" | "status" | "paymentStatus" | "paymentMethod">;

// What post_booking_entries() posts when a booking goes from `before` to `after`, in its
// order: earned, received, the fee, a refund. `posted` is what the booking already has; the
// database posts each kind once per booking, so those are left out here too.
export function bookingPostings(
  before: Pick<BookingLike, "status" | "paymentStatus">,
  after: BookingLike,
  opts: { feePercent?: number; posted?: Iterable<EntryKind> } = {},
): Posting[] {
  if (after.total === 0) return [];
  const posted = new Set(opts.posted ?? []);
  const online = isOnline(after.paymentMethod);
  const fee = feeFor(after.total, opts.feePercent ?? PLATFORM_FEE_PERCENT);
  const memo = `Booking ${after.ref}`;
  const moneyIn = online ? "1200" : "1000";
  const out: Posting[] = [];
  const add = (p: Posting) => {
    if (!posted.has(p.kind)) out.push(p);
  };
  // Earned: the customer owes the price once the job is done.
  if (after.status === "completed" && before.status !== "completed") {
    add({ kind: "income", memo, reference: after.ref, lines: [debit("1100", after.total), credit("4000", after.total)] });
  }
  // Paid: cash goes in the till; online money is held by reClain until the payout.
  if (after.paymentStatus === "paid" && before.paymentStatus !== "paid") {
    add({ kind: "receipt", memo, reference: after.ref, lines: [debit(moneyIn, after.total), credit("1100", after.total)] });
  }
  // reClain's fee comes out of the online money it holds, once the job is done and paid.
  if (online && fee > 0 && after.status === "completed" && after.paymentStatus === "paid") {
    add({ kind: "fee", memo: `${memo} fee`, reference: after.ref, lines: [debit("5000", fee), credit("1200", fee)] });
  }
  // Paid, then cancelled: the money goes back, so the receipt is reversed. The same when a late
  // payment lands on a booking that had already expired and lost its slot: it stays cancelled,
  // the receipt posts, and the refund posts with it, so nothing is counted as held.
  if (after.status === "cancelled" && after.paymentStatus === "paid" && (before.status !== "cancelled" || before.paymentStatus !== "paid")) {
    add({ kind: "refund", memo: `Refund for booking ${after.ref}`, reference: after.ref, lines: [debit("1100", after.total), credit(moneyIn, after.total)] });
  }
  return out;
}

export type SpendLike = Omit<SpendInput, "businessId">;

// Why record_spend() would refuse this, in its own words, or null when it's fine.
export function spendProblem(input: SpendLike, today: string): string | null {
  if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > SPEND_MAX) return "Enter an amount in shillings.";
  if (input.from !== FROM_CODES.cash && input.from !== FROM_CODES.momo) return "Say whether it was cash or mobile money.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.on) || input.on > today || input.on < addDays(today, -SPEND_DAYS_BACK)) return "Pick a date in the last year.";
  if (!isAccountCode(input.code) || !spendKind(input.code)) return "Pick what the money was for.";
  return null;
}

// The lines record_spend() writes: spending leaves the cash or mobile money account; money
// the owner puts in arrives there.
export function spendPosting(input: SpendLike): Posting {
  const kind = spendKind(input.code);
  if (!kind) throw new Error("Pick what the money was for.");
  const memo = input.memo.trim().slice(0, MEMO_MAX);
  if (input.code === MONEY_IN_CODE) {
    return { kind, memo, reference: null, lines: [debit(input.from, input.amount), credit(MONEY_IN_CODE, input.amount)] };
  }
  return { kind, memo, reference: null, lines: [debit(input.code, input.amount), credit(input.from, input.amount)] };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// to_char(date, 'DD Mon') in Postgres: "05 Oct".
export function ddMon(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]}`;
}

export function payoutMemo(periodFrom: string, periodTo: string): string {
  return `Payout from reClain for ${ddMon(periodFrom)} to ${ddMon(periodTo)}`;
}

// The lines admin_record_payout() writes: held money becomes mobile money in the owner's hands.
export function payoutPosting(amount: number, periodFrom: string, periodTo: string, payoutId: string): Posting {
  return { kind: "payout", memo: payoutMemo(periodFrom, periodTo), reference: payoutId, lines: [debit("1010", amount), credit("1200", amount)] };
}

// Which account type each side of a line touches, for anyone summing by type.
export const typeOf = (code: string) => (isAccountCode(code) ? ACCOUNT[code].type : null);
