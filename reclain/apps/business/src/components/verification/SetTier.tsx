"use client";

// The Badges table's "Set tier" control. The select only offers tiers the passed checks allow;
// the Server Action checks the same against what's saved now.

import { useId } from "react";
import { setTierAction } from "@/app/admin/verification/actions";
import { FieldError, FormMessage, invalid, useSubmit } from "@shared/components/form-bits";
import { useAnnounce } from "@shared/components/Toast";
import type { BusinessTier } from "@shared/lib/types";
import { badgeFor } from "@shared/lib/verification/rules";

export function SetTier({ businessId, businessName, current, allowed }: { businessId: string; businessName: string; current: BusinessTier; allowed: BusinessTier[] }) {
  const announce = useAnnounce();
  const { result, pending, submit, formRef, messageRef, error } = useSubmit(setTierAction, { onDone: r => announce?.(r.message ?? "Saved.") });
  const id = useId();
  // The current badge when the checks still allow it; otherwise the most the checks allow.
  const initial = allowed.includes(current) ? current : allowed[allowed.length - 1];

  return (
    <form ref={formRef} className="ver-settier" onSubmit={submit} noValidate aria-label={`Set ${businessName}'s tier`}>
      <input type="hidden" name="businessId" value={businessId} />
      <div className="field">
        <label htmlFor={`${id}-tier`} className="sr-only">
          Tier for {businessName}
        </label>
        <select id={`${id}-tier`} name="tier" key={`${businessId}-${initial}`} defaultValue={initial} disabled={pending} {...invalid(`${id}-tier-err`, error("tier"))}>
          {allowed.map(t => (
            <option key={t} value={t}>
              {badgeFor(t).label}
              {t === current ? " (now)" : ""}
            </option>
          ))}
        </select>
        <FieldError id={`${id}-tier-err`} error={error("tier")} />
      </div>
      <button type="submit" className="btn btn-black btn-sm" disabled={pending}>
        {pending ? "Saving…" : "Set tier"}
      </button>
      {result && !result.ok && <FormMessage result={result} focusRef={messageRef} />}
    </form>
  );
}
