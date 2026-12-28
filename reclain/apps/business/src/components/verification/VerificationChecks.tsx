"use client";

// The owner's checks: one card per check with its state, the team's note when it failed, and
// a form to send evidence (a photo or PDF plus a note). Only a check that hasn't been sent, or
// one that failed, can be sent; the Server Action and the data layer check the same.

import { useEffect, useId, useRef, useState } from "react";
import { submitCheckAction } from "@/app/(dashboard)/verification/actions";
import { Icon } from "@shared/components/Icon";
import { FieldError, FormMessage, invalid, useSubmit } from "@shared/components/form-bits";
import { useAnnounce } from "@shared/components/Toast";
import { formatDate, localParts } from "@shared/lib/time";
import type { BusinessCheck, CheckKind } from "@shared/lib/types";
import { badgeFor, canSend, CHECK_KIND_ORDER, CHECK_KINDS, CHECK_STATE_LABEL, checkState, EVIDENCE_TYPES, kindWord, NOTE_MAX, tierNeeding, type CheckState } from "@shared/lib/verification/rules";

const PILL: Record<CheckState, string> = { not_sent: "pill-mute", waiting: "pill-warn", passed: "pill-ok", failed: "pill-err" };

const day = (iso: string) => formatDate(localParts(iso).date);

export function VerificationChecks({ businessId, checks, security }: { businessId: string; checks: BusinessCheck[]; security: boolean }) {
  const [open, setOpen] = useState<CheckKind | null>(null);
  const announce = useAnnounce();
  const byKind = new Map(checks.map(c => [c.kind, c]));

  const done = (text: string) => {
    setOpen(null);
    announce?.(text);
  };

  return (
    <ul className="ver-checks">
      {CHECK_KIND_ORDER.map(kind => {
        const check = byKind.get(kind);
        return (
          <li key={kind}>
            <CheckCard
              businessId={businessId}
              kind={kind}
              check={check}
              security={security}
              open={open === kind}
              onOpen={() => setOpen(kind)}
              onClose={() => setOpen(null)}
              onDone={done}
            />
          </li>
        );
      })}
    </ul>
  );
}

function CheckCard({
  businessId,
  kind,
  check,
  security,
  open,
  onOpen,
  onClose,
  onDone,
}: {
  businessId: string;
  kind: CheckKind;
  check: BusinessCheck | undefined;
  security: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const info = CHECK_KINDS[kind];
  const state = checkState(check);
  const sendable = canSend(check);
  const id = useId();
  const sendBtn = useRef<HTMLButtonElement>(null);
  const needed = badgeFor(tierNeeding(kind, { security })).label;

  const close = () => {
    onClose();
    requestAnimationFrame(() => sendBtn.current?.focus());
  };

  return (
    <article className={`ver-check is-${state}`} aria-labelledby={`${id}-h`}>
      <div className="ver-check-head">
        <h3 id={`${id}-h`}>{info.label}</h3>
        <span className={`pill ${PILL[state]}`}>{CHECK_STATE_LABEL[state]}</span>
      </div>
      <p className="ver-check-proves">
        {info.proves}. <span className="muted">Needed for {needed}.</span>
      </p>
      {check && (
        <p className="ver-check-dates muted">
          Sent {day(check.submittedAt)}
          {check.reviewedAt && state !== "waiting" && <> · Reviewed {day(check.reviewedAt)}</>}
        </p>
      )}
      {state === "failed" && (
        <p className="ver-check-note" role="note">
          <Icon name="alert" />
          <span>
            <b>From the team:</b> {check?.reviewNote || "Please send this again with clearer evidence."}
          </span>
        </p>
      )}
      {state === "waiting" && <p className="ver-check-wait muted">With the team. You&apos;ll see the result here.</p>}
      {sendable && !open && (
        <button ref={sendBtn} type="button" className="btn btn-black" onClick={onOpen}>
          <Icon name={state === "failed" ? "arrow" : "plus"} />
          Send evidence
        </button>
      )}
      {sendable && open && <EvidenceForm businessId={businessId} kind={kind} resend={state === "failed"} onCancel={close} onDone={onDone} />}
    </article>
  );
}

function EvidenceForm({ businessId, kind, resend, onCancel, onDone }: { businessId: string; kind: CheckKind; resend: boolean; onCancel: () => void; onDone: (msg: string) => void }) {
  const info = CHECK_KINDS[kind];
  const { result, pending, submit, formRef, messageRef, error } = useSubmit(submitCheckAction, { onDone: r => onDone(r.message ?? "Sent.") });
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <form ref={formRef} className="card dash-form ver-form" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="kind" value={kind} />
      <h4 id={`${id}-title`} ref={title} tabIndex={-1}>
        {resend ? `Send your ${kindWord(kind)} again` : `Send your ${kindWord(kind)}`}
      </h4>
      <p className="ver-form-what">{info.upload}</p>
      <div className="field">
        <label htmlFor={`${id}-file`}>
          Photo or PDF {!info.fileRequired && <span className="hint">(optional if the note has it all)</span>}
        </label>
        <input id={`${id}-file`} type="file" name="evidence" accept={EVIDENCE_TYPES.join(",")} disabled={pending} {...invalid(`${id}-file-err`, error("evidence"))} />
        <small className="hint">JPEG, PNG, WebP or PDF, up to 8 MB. Only the reClain team sees it.</small>
        <FieldError id={`${id}-file-err`} error={error("evidence")} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-note`}>
          Note {info.fileRequired && <span className="hint">(optional)</span>}
        </label>
        <textarea
          id={`${id}-note`}
          name="note"
          rows={3}
          maxLength={NOTE_MAX}
          placeholder={kind === "references" ? "Joy Kemigisha 0772 123 456, Sam Okello 0701 234 567, Ann Nabirye 0756 345 678" : "Anything the team should know."}
          {...invalid(`${id}-note-err`, error("note"))}
        />
        <small className="hint">{info.tip}</small>
        <FieldError id={`${id}-note-err`} error={error("note")} />
      </div>
      <FormMessage result={result} focusRef={messageRef} />
      <div className="dash-form-btns">
        <button type="submit" className="btn btn-black" disabled={pending}>
          {pending ? "Sending…" : "Send to the team"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={onCancel}>
          Close without sending
        </button>
      </div>
    </form>
  );
}
