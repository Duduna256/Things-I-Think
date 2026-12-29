// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNT, CHART, FROM_CODES, SPEND_CODES, accountName, spendKind } from "./chart";
import { bookingPostings, ddMon, feeFor, isBalanced, payoutMemo, payoutPosting, spendPosting, spendProblem, type BookingLike } from "./posting";

const booking = (over: Partial<BookingLike> = {}): BookingLike => ({
  ref: "RCL-7Q2KX",
  total: 40000,
  status: "confirmed",
  paymentStatus: "unpaid",
  paymentMethod: "mtn",
  ...over,
});

test("the chart matches ensure_ledger(): twelve accounts with the database's codes and types", () => {
  assert.equal(CHART.length, 12);
  assert.deepEqual(
    CHART.map(a => a.code),
    ["1000", "1010", "1100", "1200", "3000", "4000", "5000", "5100", "5200", "5300", "5400", "5900"],
  );
  assert.equal(ACCOUNT["1200"].name, "Held by reClain");
  assert.equal(ACCOUNT["3000"].type, "equity");
  assert.equal(ACCOUNT["4000"].type, "income");
  assert.ok(CHART.filter(a => a.type === "expense").every(a => a.code.startsWith("5")));
  assert.equal(accountName("5300"), "Transport");
  assert.equal(accountName("9999"), "Account 9999");
});

test("spend kinds follow record_spend(): wages, supplier, expense, money in", () => {
  assert.equal(spendKind("5100"), "wage");
  assert.equal(spendKind("5200"), "supplier");
  assert.equal(spendKind("5300"), "expense");
  assert.equal(spendKind("5900"), "expense");
  assert.equal(spendKind("3000"), "money_in");
  assert.equal(spendKind("4000"), null); // income isn't something you spend on
  assert.equal(spendKind("1000"), null);
  assert.ok(SPEND_CODES.every(c => spendKind(c)));
});

test("the fee rounds like Postgres round(): halves go up, whole shillings only", () => {
  assert.equal(feeFor(40000), 4000);
  assert.equal(feeFor(12345), 1235); // 1234.5 -> 1235
  assert.equal(feeFor(12344), 1234); // 1234.4 -> 1234
  assert.equal(feeFor(5), 1); // 0.5 -> 1
  assert.equal(feeFor(4), 0); // 0.4 -> 0
  assert.equal(feeFor(0), 0);
  assert.equal(feeFor(33333, 15), 5000); // 4999.95 -> 5000
  assert.equal(feeFor(1, 1), 0); // 0.01 -> 0
});

test("completing an unpaid online booking posts the income only", () => {
  const out = bookingPostings(booking(), booking({ status: "completed" }));
  assert.deepEqual(
    out.map(p => p.kind),
    ["income"],
  );
  assert.deepEqual(out[0].lines, [
    { code: "1100", debit: 40000, credit: 0 },
    { code: "4000", debit: 0, credit: 40000 },
  ]);
  assert.equal(out[0].memo, "Booking RCL-7Q2KX");
  assert.equal(out[0].reference, "RCL-7Q2KX");
  assert.ok(out.every(p => isBalanced(p.lines)));
});

test("paying online puts the money with reClain; paying cash puts it in the till", () => {
  const [online] = bookingPostings(booking(), booking({ paymentStatus: "paid" }));
  assert.equal(online.kind, "receipt");
  assert.deepEqual(online.lines, [
    { code: "1200", debit: 40000, credit: 0 },
    { code: "1100", debit: 0, credit: 40000 },
  ]);
  const [cash] = bookingPostings(booking({ paymentMethod: "cash" }), booking({ paymentMethod: "cash", paymentStatus: "paid" }));
  assert.equal(cash.kind, "receipt");
  assert.equal(cash.lines[0].code, "1000");
});

test("the fee comes out of held money once the job is done and paid online, never for cash", () => {
  // Paid at booking time, completed later: income then the fee, in the trigger's order.
  const done = bookingPostings(booking({ paymentStatus: "paid" }), booking({ paymentStatus: "paid", status: "completed" }), { posted: ["receipt"] });
  assert.deepEqual(
    done.map(p => p.kind),
    ["income", "fee"],
  );
  assert.deepEqual(done[1].lines, [
    { code: "5000", debit: 4000, credit: 0 },
    { code: "1200", debit: 0, credit: 4000 },
  ]);
  assert.equal(done[1].memo, "Booking RCL-7Q2KX fee");
  // Completed first, paid later: the receipt and then the fee.
  const paidLater = bookingPostings(booking({ status: "completed" }), booking({ status: "completed", paymentStatus: "paid" }), { posted: ["income"] });
  assert.deepEqual(
    paidLater.map(p => p.kind),
    ["receipt", "fee"],
  );
  // Cash: completed and paid in one go posts income and receipt, no fee.
  const cash = bookingPostings(booking({ paymentMethod: "cash" }), booking({ paymentMethod: "cash", status: "completed", paymentStatus: "paid" }));
  assert.deepEqual(
    cash.map(p => p.kind),
    ["income", "receipt"],
  );
  // The fee posts once: a later update of a completed, paid booking adds nothing.
  const again = bookingPostings(
    booking({ status: "completed", paymentStatus: "paid" }),
    booking({ status: "completed", paymentStatus: "paid" }),
    { posted: ["income", "receipt", "fee"] },
  );
  assert.deepEqual(again, []);
});

test("cancelling a paid booking reverses the receipt; an unpaid one posts nothing", () => {
  const [refund] = bookingPostings(booking({ paymentStatus: "paid" }), booking({ paymentStatus: "paid", status: "cancelled" }), { posted: ["receipt"] });
  assert.equal(refund.kind, "refund");
  assert.equal(refund.memo, "Refund for booking RCL-7Q2KX");
  assert.deepEqual(refund.lines, [
    { code: "1100", debit: 40000, credit: 0 },
    { code: "1200", debit: 0, credit: 40000 },
  ]);
  const cash = bookingPostings(
    booking({ paymentMethod: "cash", paymentStatus: "paid" }),
    booking({ paymentMethod: "cash", paymentStatus: "paid", status: "cancelled" }),
    { posted: ["receipt"] },
  );
  assert.equal(cash[0].lines[1].code, "1000");
  assert.deepEqual(bookingPostings(booking(), booking({ status: "cancelled" })), []);
  // A free booking never posts anything.
  assert.deepEqual(bookingPostings(booking({ total: 0 }), booking({ total: 0, status: "completed", paymentStatus: "paid" })), []);
});

test("spending leaves cash or mobile money; money put in arrives there", () => {
  const supplies = spendPosting({ code: "5200", amount: 85000, from: FROM_CODES.cash, memo: "  Braiding hair, Kikuubo  ", on: "2030-01-05" });
  assert.equal(supplies.kind, "supplier");
  assert.equal(supplies.memo, "Braiding hair, Kikuubo");
  assert.deepEqual(supplies.lines, [
    { code: "5200", debit: 85000, credit: 0 },
    { code: "1000", debit: 0, credit: 85000 },
  ]);
  const wages = spendPosting({ code: "5100", amount: 200000, from: FROM_CODES.momo, memo: "", on: "2030-01-05" });
  assert.equal(wages.kind, "wage");
  assert.equal(wages.lines[1].code, "1010");
  const float = spendPosting({ code: "3000", amount: 50000, from: FROM_CODES.cash, memo: "Float", on: "2030-01-05" });
  assert.equal(float.kind, "money_in");
  assert.deepEqual(float.lines, [
    { code: "1000", debit: 50000, credit: 0 },
    { code: "3000", debit: 0, credit: 50000 },
  ]);
  assert.ok([supplies, wages, float].every(p => isBalanced(p.lines)));
});

test("spendProblem refuses what record_spend() refuses, in its words", () => {
  const today = "2030-01-20";
  const good = { code: "5300", amount: 15000, from: FROM_CODES.cash, memo: "Boda to Ntinda", on: "2030-01-19" };
  assert.equal(spendProblem(good, today), null);
  assert.match(spendProblem({ ...good, amount: 0 }, today)!, /amount in shillings/);
  assert.match(spendProblem({ ...good, amount: 1500.5 }, today)!, /amount in shillings/);
  assert.match(spendProblem({ ...good, amount: 100_000_001 }, today)!, /amount in shillings/);
  assert.match(spendProblem({ ...good, from: "1200" as "1000" }, today)!, /cash or mobile money/);
  assert.match(spendProblem({ ...good, on: "2030-01-21" }, today)!, /date in the last year/);
  assert.match(spendProblem({ ...good, on: "2029-01-18" }, today)!, /date in the last year/); // 367 days back
  assert.equal(spendProblem({ ...good, on: "2029-01-19" }, today), null); // 366 days back is allowed
  assert.match(spendProblem({ ...good, on: "not a date" }, today)!, /date in the last year/);
  assert.match(spendProblem({ ...good, code: "4000" }, today)!, /what the money was for/);
  assert.match(spendProblem({ ...good, code: "5000" }, today)!, /what the money was for/); // the fee posts itself
});

test("a payout moves held money to mobile money, worded like admin_record_payout()", () => {
  assert.equal(ddMon("2030-01-05"), "05 Jan");
  assert.equal(payoutMemo("2030-01-01", "2030-01-31"), "Payout from reClain for 01 Jan to 31 Jan");
  const p = payoutPosting(150000, "2030-01-01", "2030-01-31", "po-1");
  assert.equal(p.kind, "payout");
  assert.equal(p.reference, "po-1");
  assert.deepEqual(p.lines, [
    { code: "1010", debit: 150000, credit: 0 },
    { code: "1200", debit: 0, credit: 150000 },
  ]);
});

test("isBalanced wants equal debits and credits, something on each line, and no line both ways", () => {
  assert.equal(isBalanced([]), false);
  assert.equal(
    isBalanced([
      { code: "1000", debit: 10, credit: 0 },
      { code: "4000", debit: 0, credit: 5 },
    ]),
    false,
  );
  assert.equal(
    isBalanced([
      { code: "1000", debit: 10, credit: 10 },
      { code: "4000", debit: 10, credit: 10 },
    ]),
    false,
  );
});

test("a payment that lands after the booking expired and lost its slot is received and refunded at once", () => {
  const late = bookingPostings(booking({ status: "cancelled" }), booking({ status: "cancelled", paymentStatus: "paid" }));
  assert.deepEqual(
    late.map(p => p.kind),
    ["receipt", "refund"],
  );
  assert.deepEqual(late[0].lines, [
    { code: "1200", debit: 40000, credit: 0 },
    { code: "1100", debit: 0, credit: 40000 },
  ]);
  assert.deepEqual(late[1].lines, [
    { code: "1100", debit: 40000, credit: 0 },
    { code: "1200", debit: 0, credit: 40000 },
  ]);
  // Nothing posts twice, and a later change to the same cancelled, paid booking posts nothing.
  assert.deepEqual(bookingPostings(booking({ status: "cancelled" }), booking({ status: "cancelled", paymentStatus: "paid" }), { posted: ["receipt", "refund"] }), []);
  assert.deepEqual(bookingPostings(booking({ status: "cancelled", paymentStatus: "paid" }), booking({ status: "cancelled", paymentStatus: "paid" })), []);
});
