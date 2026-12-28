"use client";

// One queue row's decision: a note and two submit buttons, Pass and Fail. The button pressed
// travels as the "status" field (useSubmit passes the submitter), and a fail needs a note.

import { useId } from "react";
import { reviewCheckAction } from "@/app/admin/verification/actions";
import { FieldError, FormMessage, invalid, useSubmit } from "@shared/components/form-bits";
import { useAnnounce } from "@shared/components/Toast";
import { NOTE_MAX } from "@shared/lib/verification/rules";

export function ReviewCheck({ checkId, businessName, kindLabel }: { checkId: string; businessName: string; kindLabel: string }) {
  const announce = useAnnounce();
  const { result, pending, submit, formRef, messageRef, error } = useSubmit(reviewCheckAction, { onDone: r => announce?.(r.message ?? "Saved.") });
  const id = useId();

  return (
    <form ref={formRef} className="ver-review" onSubmit={submit} noValidate aria-label={`Decide ${businessName}'s ${kindLabel.toLowerCase()} check`}>
      <input type="hidden" name="checkId" value={checkId} />
      <div className="field">
        <label htmlFor={`${id}-note`}>
          Note to the owner <span className="hint">(needed for a fail)</span>
        </label>
        <textarea id={`${id}-note`} name="note" rows={2} maxLength={NOTE_MAX} placeholder="The photo is too blurry to read the ID number." {...invalid(`${id}-note-err`, error("note"))} />
        <FieldError id={`${id}-note-err`} error={error("note")} />
      </div>
      <div className="ver-review-btns">
        <button type="submit" name="status" value="passed" className="btn btn-black btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Pass"}
        </button>
        <button type="submit" name="status" value="failed" className="btn btn-danger btn-sm" disabled={pending}>
          Fail
        </button>
      </div>
      {result && !result.ok && <FormMessage result={result} focusRef={messageRef} />}
    </form>
  );
}
