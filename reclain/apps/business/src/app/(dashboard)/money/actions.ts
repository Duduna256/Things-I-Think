"use server";

import { SPEND_LABEL, type SpendCode } from "@shared/lib/books";
import { data, isDataError } from "@shared/lib/data";
import { ugx } from "@shared/lib/format";
import { todayLocal } from "@shared/lib/time";
import type { FormResult } from "@/components/dashboard/types";
import { ownedBusiness, refreshBusiness } from "../../_lib/context";
import { parseSpendForm } from "./schemas";

// Record spending, or money the owner put into the business. Writes one balanced entry
// through the data layer (record_spend() on the database); nothing is ever edited after.
export async function recordSpendAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const owned = await ownedBusiness(formData.get("businessId"));
  if (!owned.ok) return { message: owned.error };
  const { business } = owned;

  const parsed = parseSpendForm(formData, { today: todayLocal() });
  if (!parsed.ok) return { message: "Check the highlighted fields and try again.", errors: parsed.errors };

  try {
    await data.books.recordSpend({ businessId: business.id, ...parsed.value });
  } catch (e) {
    if (isDataError(e)) return { message: e.message };
    console.error("recordSpend failed", e);
    return { message: "We couldn't record that just now. Try again in a minute." };
  }
  refreshBusiness(business.slug);
  const what = SPEND_LABEL[parsed.value.code as SpendCode].toLowerCase();
  return {
    ok: true,
    message: parsed.value.code === "3000" ? `Recorded ${ugx(parsed.value.amount)} put into the business.` : `Recorded ${ugx(parsed.value.amount)} spent on ${what}.`,
  };
}
