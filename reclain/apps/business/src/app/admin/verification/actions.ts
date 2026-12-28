"use server";

// The team's decisions: pass or fail a check, and grant a tier. Admins only. The tier action
// checks the ladder itself (highestTierAllowed), because the database's own check asks for
// less than the app promises customers.

import { revalidatePath } from "next/cache";
import { SECURITY_CATEGORY, site } from "@shared/config/site";
import { getSessionUser } from "@shared/lib/auth";
import { data, isDataError } from "@shared/lib/data";
import { badgeFor, CHECK_KINDS, highestTierAllowed, kindWord, kindWords, missingFor, tierAbove } from "@shared/lib/verification/rules";
import type { FormResult } from "@/components/dashboard/types";
import { parseReviewForm, parseTierForm } from "@/app/(dashboard)/verification/schemas";

const ADMINS_ONLY = `Only ${site.shortName} admins can do that. Log in with an admin account.`;

function refresh() {
  revalidatePath("/admin/verification");
  revalidatePath("/", "layout");
}

// Pass or fail one check from the queue. A fail carries a note the owner reads.
export async function reviewCheckAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await getSessionUser();
  if (!user?.isAdmin) return { message: ADMINS_ONLY };
  const parsed = parseReviewForm(formData);
  if (!parsed.ok) return { message: parsed.errors.note ?? parsed.errors.status ?? parsed.errors.checkId ?? "Check the form and try again.", errors: parsed.errors };
  const { checkId, status, note } = parsed.value;
  try {
    const check = await data.verification.adminReviewCheck(checkId, status, note);
    refresh();
    const label = CHECK_KINDS[check.kind] ? kindWord(check.kind) : "check";
    return { ok: true, message: status === "passed" ? `Passed their ${label}.` : `Failed their ${label}. The owner sees your note and can send it again.` };
  } catch (e) {
    if (isDataError(e)) return { message: e.message };
    console.error("reviewCheck failed", e);
    return { message: "We couldn't save that decision just now. Try again in a minute." };
  }
}

// Grant (or take back) a tier. Only a tier the passed checks allow can be granted.
export async function setTierAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await getSessionUser();
  if (!user?.isAdmin) return { message: ADMINS_ONLY };
  const parsed = parseTierForm(formData);
  if (!parsed.ok) return { message: parsed.errors.tier ?? parsed.errors.businessId ?? "Check the form and try again.", errors: parsed.errors };
  const { businessId, tier } = parsed.value;
  try {
    const business = (await data.listBusinessesForAdmin()).find(b => b.id === businessId);
    if (!business) return { message: "We couldn't find that business. Refresh the page and try again." };
    if (business.tier === tier) return { ok: true, message: `${business.name} is already ${badgeFor(tier).label}.` };
    // Checked against the checks saved now, not the page as loaded, so a stale tab can't grant too much.
    const security = business.categoryId === SECURITY_CATEGORY;
    const checks = await data.verification.listChecks(business.id);
    if (tierAbove(tier, highestTierAllowed(checks, { security }))) {
      const missing = kindWords(missingFor(tier, checks, { security }));
      return { message: `Not yet: ${missing} still to pass before ${business.name} can be ${badgeFor(tier).label}.`, errors: { tier: "Pick a tier the passed checks allow." } };
    }
    const updated = await data.verification.adminSetTier(business.id, tier);
    refresh();
    return { ok: true, message: `${updated.name} is now ${badgeFor(updated.tier).label}.` };
  } catch (e) {
    if (isDataError(e)) return { message: e.message };
    console.error("setTier failed", e);
    return { message: "We couldn't change that just now. Try again in a minute." };
  }
}
