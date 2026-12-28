import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDate, parsePayoutForm, parseSpendForm } from "./schemas";

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

const today = "2030-01-20";

test("parseDate wants a real calendar date", () => {
  assert.equal(parseDate("2030-01-20"), "2030-01-20");
  assert.equal(parseDate("2030-02-30"), null);
  assert.equal(parseDate("20/01/2030"), null);
  assert.equal(parseDate(""), null);
});

test("a spend needs an amount, what it was for, where it came from and a date", () => {
  const r = parseSpendForm(form({ amount: "UGX 15,000", code: "5300", from: "cash", on: "2030-01-19", memo: "  Boda to Ntinda " }), { today });
  assert.deepEqual(r, { ok: true, value: { amount: 15000, code: "5300", from: "1000", on: "2030-01-19", memo: "Boda to Ntinda" } });
  const momo = parseSpendForm(form({ amount: "200000", code: "3000", from: "momo", on: today, memo: "" }), { today });
  assert.ok(momo.ok && momo.value.from === "1010" && momo.value.code === "3000");

  const bad = parseSpendForm(form({ amount: "fifteen", code: "4000", from: "bank", on: "", memo: "m".repeat(201) }), { today });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.match(bad.errors.amount, /amount in shillings/);
  assert.match(bad.errors.code, /what the money was for/);
  assert.match(bad.errors.from, /cash or mobile money/);
  assert.match(bad.errors.on, /Pick the date/);
  assert.match(bad.errors.memo, /under 200/);
});

test("a spend can't be dated in the future, more than a year back, or be zero or huge", () => {
  const base = { amount: "5000", code: "5200", from: "cash", memo: "" };
  const future = parseSpendForm(form({ ...base, on: "2030-01-21" }), { today });
  assert.ok(!future.ok && /hasn't come yet/.test(future.errors.on));
  const old = parseSpendForm(form({ ...base, on: "2029-01-18" }), { today });
  assert.ok(!old.ok && /last year/.test(old.errors.on));
  assert.ok(parseSpendForm(form({ ...base, on: "2029-01-19" }), { today }).ok); // 366 days back, like record_spend()
  const junk = parseSpendForm(form({ ...base, on: "2030-02-30" }), { today });
  assert.ok(!junk.ok && /real date/.test(junk.errors.on));
  const zero = parseSpendForm(form({ ...base, amount: "0", on: today }), { today });
  assert.ok(!zero.ok && /amount in shillings/.test(zero.errors.amount));
  const huge = parseSpendForm(form({ ...base, amount: "100000001", on: today }), { today });
  assert.ok(!huge.ok && /more than UGX 100,000,000/.test(huge.errors.amount));
});

test("a payout needs an amount reClain actually holds and a period that has happened", () => {
  const ctx = { today, held: 150000 };
  const r = parsePayoutForm(form({ amount: "120,000", periodFrom: "2029-12-01", periodTo: "2029-12-31", reference: " MP291231.1234.A12345 " }), ctx);
  assert.deepEqual(r, { ok: true, value: { amount: 120000, periodFrom: "2029-12-01", periodTo: "2029-12-31", reference: "MP291231.1234.A12345" } });
  assert.ok(parsePayoutForm(form({ amount: "150000", periodFrom: "2029-12-01", periodTo: "2029-12-31", reference: "" }), ctx).ok); // everything held

  const over = parsePayoutForm(form({ amount: "150001", periodFrom: "2029-12-01", periodTo: "2029-12-31", reference: "" }), ctx);
  assert.ok(!over.ok && /holds UGX 150,000/.test(over.errors.amount));
  const none = parsePayoutForm(form({ amount: "1000", periodFrom: "2029-12-01", periodTo: "2029-12-31", reference: "" }), { today, held: 0 });
  assert.ok(!none.ok && /nothing to pay out/.test(none.errors.amount));
});

test("a payout's period is two real dates in order, not ending in the future", () => {
  const ctx = { today, held: 150000 };
  const missing = parsePayoutForm(form({ amount: "1000", periodFrom: "", periodTo: "", reference: "" }), ctx);
  assert.ok(!missing.ok && /first day/.test(missing.errors.periodFrom) && /last day/.test(missing.errors.periodTo));
  const backwards = parsePayoutForm(form({ amount: "1000", periodFrom: "2030-01-10", periodTo: "2030-01-05", reference: "" }), ctx);
  assert.ok(!backwards.ok && /on or after it starts/.test(backwards.errors.periodTo));
  const future = parsePayoutForm(form({ amount: "1000", periodFrom: "2030-01-10", periodTo: "2030-01-21", reference: "" }), ctx);
  assert.ok(!future.ok && /in the future/.test(future.errors.periodTo));
  const longRef = parsePayoutForm(form({ amount: "1000", periodFrom: "2030-01-01", periodTo: "2030-01-19", reference: "x".repeat(81) }), ctx);
  assert.ok(!longRef.ok && /under 80/.test(longRef.errors.reference));
});
