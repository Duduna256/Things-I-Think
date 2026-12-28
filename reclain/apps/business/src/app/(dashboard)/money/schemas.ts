// Checks what the Money page's forms send before anything reaches the data layer: the
// "record spending or money in" form, and the admin's payout form. Pure, so it's unit-tested.
// Every message says what's wrong and how to fix it.

import { FROM_CODES, MEMO_MAX, REFERENCE_MAX, SPEND_CODES, SPEND_DAYS_BACK, SPEND_MAX, type FromKey, type SpendCode } from "@shared/lib/books";
import { ugx } from "@shared/lib/format";
import { addDays } from "@shared/lib/time";
import type { SpendInput } from "@shared/lib/types";
import { parseDateParam } from "@/components/dashboard/logic";
import { parseUgx, type FormLike, type Parsed } from "@/components/dashboard/schemas";

const text = (fd: FormLike, key: string): string => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

const isSpendCode = (v: string): v is SpendCode => (SPEND_CODES as readonly string[]).includes(v);
const isFromKey = (v: string): v is FromKey => v in FROM_CODES;

// A date typed or picked in a form: YYYY-MM-DD and real, or null.
export function parseDate(raw: string): string | null {
  const d = parseDateParam(raw, "");
  return d || null;
}

// ---------- Record spending or money in ----------

export type SpendForm = Omit<SpendInput, "businessId">;

export function parseSpendForm(fd: FormLike, ctx: { today: string }): Parsed<SpendForm> {
  const errors: Record<string, string> = {};

  const amount = parseUgx(text(fd, "amount"));
  if (amount === null || amount <= 0) errors.amount = "Enter the amount in shillings, like 15000.";
  else if (amount > SPEND_MAX) errors.amount = `That's more than ${ugx(SPEND_MAX)}. Check the amount.`;

  const code = text(fd, "code");
  if (!isSpendCode(code)) errors.code = "Pick what the money was for.";

  const fromKey = text(fd, "from");
  if (!isFromKey(fromKey)) errors.from = "Say whether it was cash or mobile money.";

  const rawOn = text(fd, "on").trim();
  const on = parseDate(rawOn);
  if (!on) errors.on = rawOn ? "Pick a real date." : "Pick the date.";
  else if (on > ctx.today) errors.on = "That date hasn't come yet. Pick today or a day before.";
  else if (on < addDays(ctx.today, -SPEND_DAYS_BACK)) errors.on = "Pick a date in the last year.";

  const memo = text(fd, "memo").trim();
  if (memo.length > MEMO_MAX) errors.memo = `Keep the note under ${MEMO_MAX} characters.`;

  if (Object.keys(errors).length || amount === null || !isSpendCode(code) || !isFromKey(fromKey) || !on) return { ok: false, errors };
  return { ok: true, value: { amount, code, from: FROM_CODES[fromKey], on, memo } };
}

// ---------- The admin's payout form ----------

export interface PayoutForm {
  amount: number;
  periodFrom: string;
  periodTo: string;
  reference: string;
}

// `held` is what reClain holds for the business right now: a payout can't be more than that.
export function parsePayoutForm(fd: FormLike, ctx: { today: string; held: number }): Parsed<PayoutForm> {
  const errors: Record<string, string> = {};

  const amount = parseUgx(text(fd, "amount"));
  if (amount === null || amount <= 0) errors.amount = "Enter the amount sent, in shillings.";
  else if (amount > ctx.held) {
    errors.amount =
      ctx.held > 0
        ? `reClain holds ${ugx(ctx.held)} for this business, so the payout can't be more than that.`
        : "reClain holds nothing for this business right now, so there's nothing to pay out.";
  }

  const periodFrom = parseDate(text(fd, "periodFrom").trim());
  const periodTo = parseDate(text(fd, "periodTo").trim());
  if (!periodFrom) errors.periodFrom = "Pick the first day the payout covers.";
  if (!periodTo) errors.periodTo = "Pick the last day the payout covers.";
  else if (periodTo > ctx.today) errors.periodTo = "The period can't end in the future.";
  else if (periodFrom && periodTo < periodFrom) errors.periodTo = "The period has to end on or after it starts.";

  const reference = text(fd, "reference").trim();
  if (reference.length > REFERENCE_MAX) errors.reference = `Keep the reference under ${REFERENCE_MAX} characters.`;

  if (Object.keys(errors).length || amount === null || !periodFrom || !periodTo) return { ok: false, errors };
  return { ok: true, value: { amount, periodFrom, periodTo, reference } };
}
