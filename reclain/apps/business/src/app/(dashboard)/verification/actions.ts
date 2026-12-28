"use server";

// The owner sends evidence for one check. The action checks the business is theirs, that the
// check can be sent right now (not passed, not already waiting), reads the file out of the
// form, and lets the data layer (and the database trigger) have the last word.

import { data, isDataError } from "@shared/lib/data";
import type { UploadFile } from "@shared/lib/types";
import { canSend, checkState, kindWord } from "@shared/lib/verification/rules";
import type { FormResult } from "@/components/dashboard/types";
import { ownedBusiness, refreshBusiness } from "../../_lib/context";
import { parseSubmitCheckForm } from "./schemas";

export async function submitCheckAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const owned = await ownedBusiness(formData.get("businessId"));
  if (!owned.ok) return { message: owned.error };
  const { business } = owned;

  const parsed = parseSubmitCheckForm(formData);
  if (!parsed.ok) return { message: "Check the highlighted fields and try again.", errors: parsed.errors };
  const { kind, note, file } = parsed.value;

  try {
    // Checked against what's saved now, not what was on screen, so a stale tab can't resend.
    const existing = (await data.verification.listChecks(business.id)).find(c => c.kind === kind);
    if (existing && !canSend(existing)) {
      return {
        message:
          checkState(existing) === "passed"
            ? `Your ${kindWord(kind)} check has already passed. Email us if something changed.`
            : `Your ${kindWord(kind)} is already with the team. We'll let you know here when it's reviewed.`,
      };
    }
    const upload: UploadFile | null = file ? { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) } : null;
    await data.verification.submitCheck({ businessId: business.id, kind, note }, upload);
  } catch (e) {
    if (isDataError(e)) return { message: e.message };
    console.error("submitCheck failed", e);
    return { message: "We couldn't send that just now. Check your connection and try again." };
  }
  refreshBusiness(business.slug);
  return { ok: true, message: `Sent. The team will look at your ${kindWord(kind)} and you'll see the result here.` };
}
