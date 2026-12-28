import "server-only";
// Money and books (supabase back end). Reads go through the logged-in person's client, so row
// security decides whose books they see (owners their own, admins everyone's). Nothing writes
// ledger rows directly: spending goes through record_spend() and payouts through
// admin_record_payout(), which post balanced entries and refuse bad input in their own words.

import { REFERENCE_MAX, spendProblem } from "../books";
import { createClient } from "../supabase/server";
import { todayLocal } from "../time";
import type { LedgerAccount, LedgerEntry, Payout } from "../types";
import { DataError, fromPostgrest } from "./errors";
import type { BooksSource } from "./source";
import { must, uid, type Row } from "./supabase-core";

export function mapAccount(r: Row): LedgerAccount {
  return { id: r.id, businessId: r.business_id, code: r.code, name: r.name, type: r.type };
}

// An entry with its lines; each line carries its account's code through the join.
export const ENTRY_SELECT = "*, ledger_lines(account_id, debit, credit, ledger_accounts(code))";

export function mapEntry(r: Row): LedgerEntry {
  const lines = ((r.ledger_lines ?? []) as Row[]).map(l => ({
    accountId: l.account_id,
    code: String(l.ledger_accounts?.code ?? ""),
    debit: l.debit ?? 0,
    credit: l.credit ?? 0,
  }));
  // Debits first, as they were posted, so the lines read the same as in demo mode.
  lines.sort((a, b) => Number(b.debit > 0) - Number(a.debit > 0) || a.code.localeCompare(b.code));
  return {
    id: r.id,
    businessId: r.business_id,
    bookingId: r.booking_id ?? null,
    kind: r.kind,
    memo: r.memo ?? "",
    occurredOn: r.occurred_on,
    reference: r.reference ?? null,
    createdAt: r.created_at,
    lines,
  };
}

export function mapPayout(r: Row): Payout {
  return {
    id: r.id,
    businessId: r.business_id,
    amount: r.amount,
    periodFrom: r.period_from,
    periodTo: r.period_to,
    reference: r.reference ?? "",
    sentAt: r.sent_at,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const supabaseBooks: BooksSource = {
  async listAccounts(businessId) {
    await uid();
    const sb = await createClient();
    // Owners and admins may call ensure_ledger(); a business that was never touched gets its chart now.
    const { error } = await sb.rpc("ensure_ledger", { p_business: businessId });
    if (error) throw fromPostgrest(error, "We couldn't open the books just now.");
    const rows = await must<Row[]>(sb.from("ledger_accounts").select("*").eq("business_id", businessId).order("code"));
    return rows.map(mapAccount);
  },

  async listEntries(businessId, fromDate, toDate) {
    await uid();
    if (!DATE.test(fromDate) || !DATE.test(toDate)) throw new DataError("invalid", "Pick real dates.");
    const sb = await createClient();
    const rows = await must<Row[]>(
      sb
        .from("ledger_entries")
        .select(ENTRY_SELECT)
        .eq("business_id", businessId)
        .gte("occurred_on", fromDate)
        .lte("occurred_on", toDate)
        .order("occurred_on")
        .order("created_at"),
    );
    return rows.map(mapEntry);
  },

  async recordSpend(input) {
    await uid();
    // The function refuses the same things; checking here gives the same words without a round trip.
    const problem = spendProblem(input, todayLocal());
    if (problem) throw new DataError("invalid", problem);
    const sb = await createClient();
    const { data: id, error } = await sb.rpc("record_spend", {
      p_business: input.businessId,
      p_code: input.code,
      p_amount: input.amount,
      p_from: input.from,
      p_memo: input.memo.trim(),
      p_on: input.on,
    });
    if (error) throw fromPostgrest(error, "We couldn't record that just now. Try again.");
    if (!id) throw new DataError("unavailable", "We couldn't record that just now. Try again.");
    const row = await must<Row>(sb.from("ledger_entries").select(ENTRY_SELECT).eq("id", String(id)).single(), "Recorded, but we couldn't read it back.");
    return mapEntry(row);
  },

  async listPayouts(businessId) {
    await uid();
    const sb = await createClient();
    const rows = await must<Row[]>(sb.from("payouts").select("*").eq("business_id", businessId).order("sent_at", { ascending: false }));
    return rows.map(mapPayout);
  },

  async adminRecordPayout(input) {
    await uid();
    if (!Number.isInteger(input.amount) || input.amount <= 0) throw new DataError("invalid", "Enter the amount sent, in shillings.");
    if (!DATE.test(input.periodFrom) || !DATE.test(input.periodTo) || input.periodTo < input.periodFrom) {
      throw new DataError("invalid", "Pick the period this payout covers, with the end on or after the start.");
    }
    const sb = await createClient();
    const { data, error } = await sb.rpc("admin_record_payout", {
      p_business: input.businessId,
      p_amount: input.amount,
      p_from: input.periodFrom,
      p_to: input.periodTo,
      p_reference: input.reference.trim().slice(0, REFERENCE_MAX),
    });
    if (error) throw fromPostgrest(error, "We couldn't record that payout just now. Try again.");
    if (!data) throw new DataError("unavailable", "We couldn't record that payout just now. Try again.");
    return mapPayout(data as Row);
  },
};
