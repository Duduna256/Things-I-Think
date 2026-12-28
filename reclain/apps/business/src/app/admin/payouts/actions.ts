"use server";

import { revalidatePath } from "next/cache";
import { site } from "@shared/config/site";
import { getSessionUser } from "@shared/lib/auth";
import { balanceOf, FIRST_MONTH } from "@shared/lib/books";
import { data, isDataError } from "@shared/lib/data";
import { ugx } from "@shared/lib/format";
import { todayLocal } from "@shared/lib/time";
import { parseId } from "@/components/dashboard/schemas";
import type { FormResult } from "@/components/dashboard/types";
import { parsePayoutForm } from "@/app/(dashboard)/money/schemas";

// Record that reClain sent a business the online money it held. Admins only. Refuses more
// than is held right now, checked against the books, not the number on screen.
export async function recordPayoutAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await getSessionUser();
  if (!user?.isAdmin) return { message: `Only ${site.shortName} admins can do that. Log in with an admin account.` };
  const id = parseId(formData.get("businessId"));
  if (!id) return { message: "Something about that request looked off. Refresh the page and try again." };

  try {
    const today = todayLocal();
    const business = (await data.listBusinessesForAdmin()).find(b => b.id === id);
    if (!business) return { message: "We couldn't find that business. Refresh the page and try again." };
    const entries = await data.books.listEntries(business.id, `${FIRST_MONTH}-01`, today);
    const held = balanceOf(entries, ["1200"]);
    const parsed = parsePayoutForm(formData, { today, held });
    if (!parsed.ok) return { message: "Check the highlighted fields and try again.", errors: parsed.errors };

    const payout = await data.books.adminRecordPayout({ businessId: business.id, ...parsed.value });
    revalidatePath("/admin/payouts");
    revalidatePath("/", "layout");
    return { ok: true, message: `Recorded ${ugx(payout.amount)} paid out to ${business.name}. They now hold ${ugx(held - payout.amount)} with ${site.shortName}.` };
  } catch (e) {
    if (isDataError(e)) return { message: e.message };
    console.error("adminRecordPayout failed", e);
    return { message: "We couldn't record that just now. Try again in a minute." };
  }
}
