// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LedgerEntry } from "../types";
import { bookingPostings, payoutPosting, spendPosting, type Posting } from "./posting";
import { balanceOf, describeEntry, monthLabel, monthRange, parseMonthParam, recentMonths, shiftMonth, sortEntries, statement, summarise } from "./summary";

let n = 0;
const entry = (p: Posting, on: string, bookingId: string | null = null): LedgerEntry => ({
  id: `e${++n}`,
  businessId: "biz",
  bookingId,
  kind: p.kind,
  memo: p.memo,
  occurredOn: on,
  reference: p.reference,
  createdAt: `${on}T0${n % 10}:00:00.000Z`,
  lines: p.lines.map(l => ({ accountId: `acc-${l.code}`, ...l })),
});

const online = { ref: "RCL-A1", total: 40000, status: "confirmed" as const, paymentStatus: "unpaid" as const, paymentMethod: "mtn" as const };
const cash = { ...online, ref: "RCL-B2", total: 30000, paymentMethod: "cash" as const };

// A month in the life of a small salon.
function sample(): LedgerEntry[] {
  const out: LedgerEntry[] = [];
  // December: one online job, paid and done, so reClain holds something going into January.
  for (const p of bookingPostings(online, { ...online, paymentStatus: "paid" })) out.push(entry(p, "2029-12-28", "bk-0"));
  for (const p of bookingPostings({ ...online, paymentStatus: "paid" }, { ...online, paymentStatus: "paid", status: "completed" }, { posted: ["receipt"] })) {
    out.push(entry(p, "2029-12-30", "bk-0"));
  }
  // January
  out.push(entry(spendPosting({ code: "3000", amount: 100000, from: "1000", memo: "Float", on: "2030-01-01" }), "2030-01-01"));
  for (const p of bookingPostings(online, { ...online, paymentStatus: "paid" })) out.push(entry(p, "2030-01-03", "bk-1"));
  for (const p of bookingPostings({ ...online, paymentStatus: "paid" }, { ...online, paymentStatus: "paid", status: "completed" }, { posted: ["receipt"] })) {
    out.push(entry(p, "2030-01-06", "bk-1"));
  }
  for (const p of bookingPostings(cash, { ...cash, status: "completed", paymentStatus: "paid" })) out.push(entry(p, "2030-01-08", "bk-2"));
  out.push(entry(spendPosting({ code: "5200", amount: 25000, from: "1000", memo: "Hair from Kikuubo", on: "2030-01-10" }), "2030-01-10"));
  out.push(entry(spendPosting({ code: "5300", amount: 8000, from: "1000", memo: "Boda", on: "2030-01-12" }), "2030-01-12"));
  // Paid online, then cancelled: refunded.
  for (const p of bookingPostings(online, { ...online, paymentStatus: "paid" })) out.push(entry(p, "2030-01-14", "bk-3"));
  for (const p of bookingPostings({ ...online, paymentStatus: "paid" }, { ...online, paymentStatus: "paid", status: "cancelled" }, { posted: ["receipt"] })) {
    out.push(entry(p, "2030-01-15", "bk-3"));
  }
  out.push(entry(payoutPosting(36000, "2029-12-01", "2029-12-31", "po-1"), "2030-01-20"));
  return out;
}

test("month parsing: this month by default, past months allowed, future and junk refused", () => {
  assert.deepEqual(parseMonthParam(undefined, "2030-01"), { month: "2030-01", refused: null });
  assert.deepEqual(parseMonthParam("", "2030-01"), { month: "2030-01", refused: null });
  assert.deepEqual(parseMonthParam("2029-11", "2030-01"), { month: "2029-11", refused: null });
  assert.deepEqual(parseMonthParam("2030-01", "2030-01"), { month: "2030-01", refused: null });
  assert.deepEqual(parseMonthParam("2030-02", "2030-01"), { month: "2030-01", refused: "future" });
  assert.deepEqual(parseMonthParam("2031-01", "2030-01"), { month: "2030-01", refused: "future" });
  assert.deepEqual(parseMonthParam("2030-13", "2030-01"), { month: "2030-01", refused: "invalid" });
  assert.deepEqual(parseMonthParam("2019-12", "2030-01"), { month: "2030-01", refused: "invalid" });
  assert.deepEqual(parseMonthParam(["2029-11"], "2030-01"), { month: "2030-01", refused: "invalid" });
  assert.deepEqual(parseMonthParam("last month", "2030-01"), { month: "2030-01", refused: "invalid" });
});

test("month arithmetic crosses years and knows February", () => {
  assert.equal(shiftMonth("2030-01", -1), "2029-12");
  assert.equal(shiftMonth("2030-12", 1), "2031-01");
  assert.deepEqual(monthRange("2030-02"), { from: "2030-02-01", to: "2030-02-28" });
  assert.deepEqual(monthRange("2032-02"), { from: "2032-02-01", to: "2032-02-29" });
  assert.deepEqual(monthRange("2030-12"), { from: "2030-12-01", to: "2030-12-31" });
  assert.deepEqual(recentMonths("2030-02", 3), ["2030-02", "2030-01", "2029-12"]);
  assert.equal(monthLabel("2030-01"), "January 2030");
});

test("the cards add up the month: earned, received, fees, spent, net and what reClain holds", () => {
  const s = summarise(sample(), "2030-01");
  assert.equal(s.earned, 70000); // 40,000 online + 30,000 cash
  assert.equal(s.receivedCash, 30000);
  assert.equal(s.receivedOnline, 40000); // 40,000 + 40,000 received, 40,000 refunded
  assert.equal(s.fees, 4000);
  assert.equal(s.spent, 33000);
  assert.equal(s.moneyIn, 100000);
  assert.equal(s.net, 70000 - 4000 - 33000);
  // Held at the end of January: December's 36,000 + January's 36,000 - the 36,000 payout.
  assert.equal(s.held, 36000);
  // December on its own.
  const dec = summarise(sample(), "2029-12");
  assert.equal(dec.earned, 40000);
  assert.equal(dec.receivedOnline, 40000);
  assert.equal(dec.held, 36000);
  assert.equal(dec.spent, 0);
  // An empty month is all zeros, but what reClain holds carries forward.
  const feb = summarise(sample(), "2030-02");
  assert.deepEqual({ ...feb, held: 0 }, { earned: 0, receivedCash: 0, receivedOnline: 0, fees: 0, spent: 0, moneyIn: 0, net: 0, held: 0 });
  assert.equal(feb.held, 36000);
});

test("balanceOf sums debits less credits on the given accounts up to a date", () => {
  const all = sample();
  assert.equal(balanceOf(all, ["1000"]), 100000 + 30000 - 25000 - 8000);
  assert.equal(balanceOf(all, ["1010"]), 36000);
  assert.equal(balanceOf(all, ["1200"], "2029-12-31"), 36000);
  assert.equal(balanceOf(all, ["1100"]), 0); // everyone has paid or been refunded
});

test("the statement runs a balance over cash, mobile money and held money, never negative here", () => {
  const st = statement(sample(), "2030-01");
  assert.equal(st.opening, 36000); // December's held money
  assert.equal(st.rows.length, 11);
  assert.ok(st.rows.every(r => r.balance >= 0), "the running balance dipped below zero");
  assert.equal(st.closing, st.opening + st.totalIn - st.totalOut);
  assert.equal(st.closing, balanceOf(sample(), ["1000", "1010", "1200"]));
  // Oldest first.
  assert.deepEqual(
    st.rows.map(r => r.date),
    [...st.rows.map(r => r.date)].sort(),
  );
  // Earned rows move no money; the amount is in the note.
  const earned = st.rows.filter(r => r.kind === "income");
  assert.equal(earned.length, 2);
  assert.ok(earned.every(r => r.in === 0 && r.out === 0));
  assert.match(earned[0].note, /UGX 40,000 earned/);
  assert.equal(earned[0].what, "Earned");
  // A payout moves money between two of the owner's accounts: nothing in or out, balance
  // unchanged, the amount in the note, and the month's totals untouched by it.
  const payout = st.rows.find(r => r.kind === "payout")!;
  assert.equal(payout.in, 0);
  assert.equal(payout.out, 0);
  assert.match(payout.note, /UGX 36,000 moved from held by reClain to mobile money/);
  const before = st.rows[st.rows.indexOf(payout) - 1];
  assert.equal(payout.balance, before.balance);
  const payoutOnly = statement([entry(payoutPosting(36000, "2029-12-01", "2029-12-31", "po-9"), "2030-02-02")], "2030-02");
  assert.equal(payoutOnly.totalIn, 0);
  assert.equal(payoutOnly.totalOut, 0);
  assert.equal(payoutOnly.closing, payoutOnly.opening);
  // The refund takes the money back out.
  const refund = st.rows.find(r => r.kind === "refund")!;
  assert.equal(refund.out, 40000);
  assert.equal(refund.in, 0);
  // Nothing in a month with nothing in it; the opening balance is still right.
  const feb = statement(sample(), "2030-02");
  assert.equal(feb.rows.length, 0);
  assert.equal(feb.opening, st.closing);
});

test("entries read in plain words", () => {
  const all = sample();
  const by = (kind: LedgerEntry["kind"]) => all.find(e => e.kind === kind)!;
  assert.deepEqual(describeEntry(by("receipt")), { what: "Received online", note: "Booking RCL-A1, held by reClain until your payout." });
  const cashReceipt = all.find(e => e.kind === "receipt" && e.lines[0].code === "1000")!;
  assert.deepEqual(describeEntry(cashReceipt), { what: "Received in cash", note: "Booking RCL-B2" });
  assert.deepEqual(describeEntry(by("fee")), { what: "reClain fee", note: "Booking RCL-A1 fee" });
  assert.deepEqual(describeEntry(by("supplier")), { what: "Spent: supplies and materials", note: "Hair from Kikuubo, paid from cash" });
  assert.deepEqual(describeEntry(by("expense")), { what: "Spent: transport", note: "Boda, paid from cash" });
  assert.deepEqual(describeEntry(by("money_in")), { what: "Money put in", note: "Float, into cash" });
  assert.match(describeEntry(by("payout")).note, /^Payout from reClain for 01 Dec to 31 Dec \(ref po-1\)/);
  assert.equal(describeEntry(by("refund")).what, "Refund");
});

test("sortEntries puts the oldest first and keeps same-day entries in writing order", () => {
  const a = entry(spendPosting({ code: "5300", amount: 1, from: "1000", memo: "", on: "2030-01-02" }), "2030-01-02");
  const b = entry(spendPosting({ code: "5300", amount: 1, from: "1000", memo: "", on: "2030-01-01" }), "2030-01-01");
  const c = { ...entry(spendPosting({ code: "5300", amount: 1, from: "1000", memo: "", on: "2030-01-02" }), "2030-01-02"), createdAt: "2030-01-02T23:00:00.000Z" };
  assert.deepEqual(
    sortEntries([c, a, b]).map(e => e.id),
    [b.id, a.id, c.id],
  );
});
