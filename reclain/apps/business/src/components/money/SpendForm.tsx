"use client";

// Record spending, or money the owner put into the business. One balanced entry each time;
// nothing is edited afterwards, so a mistake is fixed with another entry.

import { useId } from "react";
import { recordSpendAction } from "@/app/(dashboard)/money/actions";
import { FROM_LABEL, MEMO_MAX, SPEND_CODES, SPEND_LABEL, type FromKey } from "@shared/lib/books";
import { FieldError, FormMessage, invalid, useSubmit } from "@shared/components/form-bits";
import { useAnnounce } from "@shared/components/Toast";

export function SpendForm({ businessId, today, earliest }: { businessId: string; today: string; earliest: string }) {
  const announce = useAnnounce();
  const { result, pending, submit, formRef, messageRef, error, clear } = useSubmit(recordSpendAction, {
    onDone: r => {
      formRef.current?.reset();
      announce?.(r.message ?? "Recorded.");
    },
  });
  const id = useId();
  const f = (name: string) => `${id}-${name}`;
  const e = (name: string) => `${id}-${name}-err`;

  return (
    <form ref={formRef} className="card dash-form money-form" onSubmit={submit} noValidate aria-labelledby={f("title")}>
      <input type="hidden" name="businessId" value={businessId} />
      <h2 id={f("title")}>Record spending or money in</h2>
      <p className="muted money-form-lede">
        Wages, supplies, transport, rent, or money you put into the business. Bookings record themselves, so there&rsquo;s no need to add those.
      </p>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={f("amount")}>Amount (UGX)</label>
          <input
            id={f("amount")}
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            placeholder="15000"
            required
            maxLength={14}
            {...invalid(e("amount"), error("amount"))}
          />
          <FieldError id={e("amount")} error={error("amount")} />
        </div>
        <div className="field">
          <label htmlFor={f("code")}>What for</label>
          <select id={f("code")} name="code" defaultValue="5200" required {...invalid(e("code"), error("code"))}>
            {SPEND_CODES.map(code => (
              <option key={code} value={code}>
                {SPEND_LABEL[code]}
              </option>
            ))}
          </select>
          <FieldError id={e("code")} error={error("code")} />
        </div>
        <fieldset className="money-from" aria-describedby={error("from") ? e("from") : undefined}>
          <legend>Paid from</legend>
          <div className="money-from-options">
            {(Object.keys(FROM_LABEL) as FromKey[]).map(key => (
              <label key={key} className="check">
                <input type="radio" name="from" value={key} defaultChecked={key === "cash"} />
                {FROM_LABEL[key]}
              </label>
            ))}
          </div>
          <FieldError id={e("from")} error={error("from")} />
        </fieldset>
        <div className="field">
          <label htmlFor={f("on")}>Date</label>
          <input id={f("on")} name="on" type="date" defaultValue={today} max={today} min={earliest} required {...invalid(e("on"), error("on"))} />
          <FieldError id={e("on")} error={error("on")} />
        </div>
        <div className="field full">
          <label htmlFor={f("memo")}>
            Note <span className="hint">(optional)</span>
          </label>
          <input id={f("memo")} name="memo" maxLength={MEMO_MAX} autoComplete="off" placeholder="Braiding hair from Kikuubo" {...invalid(e("memo"), error("memo"))} />
          <FieldError id={e("memo")} error={error("memo")} />
        </div>
      </div>
      <FormMessage result={result} focusRef={messageRef} />
      <div className="dash-form-btns">
        <button type="submit" className="btn btn-black" disabled={pending}>
          {pending ? "Recording…" : "Record it"}
        </button>
        <button type="reset" className="btn btn-ghost" disabled={pending} onClick={clear}>
          Clear
        </button>
      </div>
    </form>
  );
}
