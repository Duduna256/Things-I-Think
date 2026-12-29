import "server-only";
// Money and books (demo back end). Follows the same rules as migration 12: a chart of accounts
// per business (ensure_ledger), balanced entries only, each booking posts each kind once
// (post_booking_entries), owners record spending (record_spend) and admins record payouts
// (admin_record_payout). Entries are never edited or removed.

import {
  balanceOf,
  CHART,
  bookingPostings,
  isBalanced,
  payoutPosting,
  REFERENCE_MAX,
  spendPosting,
  spendProblem,
  type Posting,
} from "../books";
import { ugx } from "../format";
import { localParts, todayLocal } from "../time";
import type { EntryKind, LedgerAccount, LedgerEntry, Payout } from "../types";
import { db, me, newId, now, owns, type StoredBooking } from "./demo-store";
import { DataError } from "./errors";
import type { BooksSource } from "./source";

// ensure_ledger(): the standard chart, created the first time a business's books are touched.
export function ensureLedger(businessId: string): LedgerAccount[] {
  const have = db().accounts.filter(a => a.businessId === businessId);
  if (have.length < CHART.length) {
    for (const a of CHART) {
      if (!have.some(x => x.code === a.code)) {
        const account: LedgerAccount = { id: `acc-${businessId}-${a.code}`, businessId, code: a.code, name: a.name, type: a.type };
        db().accounts.push(account);
        have.push(account);
      }
    }
  }
  return have.sort((a, b) => a.code.localeCompare(b.code));
}

const kindsPosted = (bookingId: string): EntryKind[] =>
  db()
    .entries.filter(e => e.bookingId === bookingId)
    .map(e => e.kind);

// post_entry(): one balanced entry. Null when the booking already has this kind of entry.
function postEntry(businessId: string, posting: Posting, on: string, bookingId: string | null = null, createdAt: string = now()): LedgerEntry | null {
  const accounts = ensureLedger(businessId);
  if (bookingId && db().entries.some(e => e.bookingId === bookingId && e.kind === posting.kind)) return null;
  if (!isBalanced(posting.lines)) throw new DataError("invalid", "That entry doesn't balance, so it wasn't saved.");
  const lines = posting.lines.map(l => {
    const account = accounts.find(a => a.code === l.code);
    if (!account) throw new DataError("invalid", `No account ${l.code} for this business.`);
    return { accountId: account.id, code: l.code, debit: l.debit, credit: l.credit };
  });
  const entry: LedgerEntry = {
    id: newId("led"),
    businessId,
    bookingId,
    kind: posting.kind,
    memo: posting.memo.slice(0, 200),
    occurredOn: on,
    reference: posting.reference,
    createdAt,
    lines,
  };
  db().entries.push(entry);
  return entry;
}

type BookingState = Pick<StoredBooking, "id" | "businessId" | "ref" | "total" | "status" | "paymentStatus" | "paymentMethod">;

// What the bookings_post_entries trigger does after an update: demo.ts calls this after each
// change to a booking's status or payment, with a copy of the booking from before the change.
export function postBookingTransition(before: Pick<BookingState, "status" | "paymentStatus">, after: BookingState, on: string = todayLocal()): void {
  for (const p of bookingPostings(before, after, { posted: kindsPosted(after.id) })) postEntry(after.businessId, p, on, after.id);
}

// ---------- Sample books ----------

// The first time a business's books are read, its sample bookings post the entries they would
// have posted as they happened, so the Money page isn't empty. Live changes after that go
// through postBookingTransition like any other booking. The flag sits on the store, which
// outlives this module in dev (hot reloads), so the samples never post twice.
export function ensureSampleBooks(businessId: string): void {
  if (db().booksSeeded.includes(businessId)) return;
  db().booksSeeded.push(businessId);
  ensureLedger(businessId);
  const today = todayLocal();
  const day = (iso: string) => localParts(iso).date;

  // The Braid Republic's owner put in a float and bought a few things earlier this month.
  if (businessId === "biz-braid-republic") {
    const first = `${today.slice(0, 7)}-01`;
    const clamp = (d: string) => (d > today ? today : d);
    const spend = (code: string, amount: number, from: "1000" | "1010", memo: string, dayOfMonth: number) => {
      const on = clamp(`${today.slice(0, 7)}-${String(dayOfMonth).padStart(2, "0")}`);
      postEntry(businessId, spendPosting({ code, amount, from, memo, on }), on, null, `${on}T06:00:00.000Z`);
    };
    postEntry(businessId, spendPosting({ code: "3000", amount: 200000, from: "1000", memo: "Float for the month", on: first }), first, null, `${first}T05:00:00.000Z`);
    spend("5200", 85000, "1000", "Braiding hair and gel, Kikuubo", 3);
    spend("5300", 24000, "1000", "Boda to home visits", 6);
    spend("5400", 60000, "1000", "Yaka electricity", 9);
  }

  for (const b of db().bookings.filter(x => x.businessId === businessId && x.id.startsWith("bk-sample-"))) {
    if (b.total === 0) continue;
    const online = b.paymentMethod !== "cash";
    const wasPaid = b.paymentStatus === "paid" || b.paymentStatus === "refunded";
    const paid = { ...b, status: "confirmed" as const, paymentStatus: "paid" as const };
    // Online bookings are paid when they're made; cash is handed over after the job.
    if (online && wasPaid) postBookingTransition({ status: "confirmed", paymentStatus: "unpaid" }, paid, day(b.createdAt));
    if (b.status === "completed") {
      postBookingTransition({ status: "confirmed", paymentStatus: online ? "paid" : "unpaid" }, { ...b, paymentStatus: wasPaid ? "paid" : b.paymentStatus }, day(b.startsAt));
    }
    if (b.status === "cancelled" && wasPaid) {
      postBookingTransition({ status: "confirmed", paymentStatus: "paid" }, { ...b, paymentStatus: "paid" }, day(b.cancelledAt ?? b.startsAt));
    }
  }
}

// ---------- The source ----------

async function reader(businessId: string) {
  const user = await me();
  if (!owns(user, businessId)) throw new DataError("forbidden", "You don't have access to that.");
  if (!db().businesses.some(b => b.id === businessId)) throw new DataError("not_found", "We couldn't find that business.");
  ensureSampleBooks(businessId);
  return user;
}

export const demoBooks: BooksSource = {
  async listAccounts(businessId) {
    await reader(businessId);
    return ensureLedger(businessId).map(a => ({ ...a }));
  },

  async listEntries(businessId, fromDate, toDate) {
    await reader(businessId);
    return db()
      .entries.filter(e => e.businessId === businessId && e.occurredOn >= fromDate && e.occurredOn <= toDate)
      .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt))
      .map(e => ({ ...e, lines: e.lines.map(l => ({ ...l })) }));
  },

  // record_spend(): spending, or money the owner put in. The owner or an admin.
  async recordSpend(input) {
    await reader(input.businessId);
    const problem = spendProblem(input, todayLocal());
    if (problem) throw new DataError("invalid", problem);
    const entry = postEntry(input.businessId, spendPosting(input), input.on);
    if (!entry) throw new DataError("conflict", "That was already recorded.");
    return entry;
  },

  async listPayouts(businessId) {
    await reader(businessId);
    return db()
      .payouts.filter(p => p.businessId === businessId)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .map(p => ({ ...p }));
  },

  // admin_record_payout(): reClain sent the business the online money it held. Admins only, and
  // never more than the books say is held: checked here against the store, like the database
  // checks under a row lock, so two admins can't pay the same money out twice.
  async adminRecordPayout(input) {
    const user = await me();
    if (!user.isAdmin) throw new DataError("forbidden", "Admins only.");
    if (!db().businesses.some(b => b.id === input.businessId)) throw new DataError("not_found", "We couldn't find that business.");
    if (!Number.isInteger(input.amount) || input.amount <= 0) throw new DataError("invalid", "Enter the amount sent, in shillings.");
    const date = /^\d{4}-\d{2}-\d{2}$/;
    if (!date.test(input.periodFrom) || !date.test(input.periodTo) || input.periodTo < input.periodFrom) {
      throw new DataError("invalid", "Pick the period this payout covers, with the end on or after the start.");
    }
    ensureSampleBooks(input.businessId);
    const held = balanceOf(
      db().entries.filter(e => e.businessId === input.businessId),
      ["1200"],
    );
    if (input.amount > held) throw new DataError("invalid", `reClain holds only ${ugx(held)} for this business.`);
    const payout: Payout = {
      id: newId("po"),
      businessId: input.businessId,
      amount: input.amount,
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      reference: input.reference.trim().slice(0, REFERENCE_MAX),
      sentAt: now(),
    };
    db().payouts.push(payout);
    postEntry(input.businessId, payoutPosting(payout.amount, payout.periodFrom, payout.periodTo, payout.id), todayLocal());
    return { ...payout };
  },
};
