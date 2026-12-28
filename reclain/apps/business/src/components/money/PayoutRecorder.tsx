"use client";

// The admin's form for one business: reClain sent them the online money it held. The action
// refuses more than is held; the data layer posts the payout and its ledger entry.

import { useId } from "react";
import { recordPayoutAction } from "@/app/admin/payouts/actions";
import { REFERENCE_MAX } from "@shared/lib/books";
import { ugx } from "@shared/lib/format";
import { FieldError, FormMessage, invalid, useSubmit } from "@shared/components/form-bits";
import { useAnnounce } from "@shared/components/Toast";

export function PayoutRecorder({
  businessId,
  name,
  held,
  periodFrom,
  periodTo,
  today,
}: {
  businessId: string;
  name: string;
  held: number;
  periodFrom: string;
  periodTo: string;
  today: string;
}) {
  const announce = useAnnounce();
  const { result, pending, submit, formRef, messageRef, error } = useSubmit(recordPayoutAction, {
    onDone: r => {
      formRef.current?.reset();
      announce?.(r.message ?? "Recorded.");
    },
  });
  const id = useId();
  const f = (field: string) => `${id}-${field}`;
  const e = (field: string) => `${id}-${field}-err`;

  return (
    <form ref={formRef} className="money-payout-form" onSubmit={submit} noValidate aria-label={`Record a payout to ${name}`}>
      <input type="hidden" name="businessId" value={businessId} />
      <div className="money-payout-grid">
        <div className="field">
          <label htmlFor={f("amount")}>Amount (UGX)</label>
          <input
            id={f("amount")}
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={held > 0 ? String(held) : ""}
            placeholder={held > 0 ? String(held) : "0"}
            required
            maxLength={14}
            {...invalid(e("amount"), error("amount"))}
          />
          <FieldError id={e("amount")} error={error("amount")} />
        </div>
        <div className="field">
          <label htmlFor={f("periodFrom")}>Period from</label>
          <input id={f("periodFrom")} name="periodFrom" type="date" defaultValue={periodFrom} max={today} required {...invalid(e("periodFrom"), error("periodFrom"))} />
          <FieldError id={e("periodFrom")} error={error("periodFrom")} />
        </div>
        <div className="field">
          <label htmlFor={f("periodTo")}>Period to</label>
          <input id={f("periodTo")} name="periodTo" type="date" defaultValue={periodTo} max={today} required {...invalid(e("periodTo"), error("periodTo"))} />
          <FieldError id={e("periodTo")} error={error("periodTo")} />
        </div>
        <div className="field">
          <label htmlFor={f("reference")}>
            Reference <span className="hint">(MoMo transaction id)</span>
          </label>
          <input id={f("reference")} name="reference" maxLength={REFERENCE_MAX} autoComplete="off" placeholder="MP241231.1234.A12345" {...invalid(e("reference"), error("reference"))} />
          <FieldError id={e("reference")} error={error("reference")} />
        </div>
      </div>
      <FormMessage result={result} focusRef={messageRef} />
      <div className="dash-form-btns">
        <button type="submit" className="btn btn-black btn-sm" disabled={pending || held <= 0}>
          {pending ? "Recording…" : "Record payout"}
        </button>
        <span className="muted money-payout-hint">{held > 0 ? `Up to ${ugx(held)}.` : "Nothing held right now."}</span>
      </div>
    </form>
  );
}
