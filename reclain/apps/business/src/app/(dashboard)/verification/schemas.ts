// Checks what the verification forms send before anything reaches the data layer: the owner's
// "send evidence" form, and the team's review and set-tier forms. Pure, so it's unit-tested.
// Every message says what's wrong and how to fix it.

import { z } from "zod";
import { CHECK_KIND_ORDER, CHECK_KINDS, evidenceProblem, kindWord, NOTE_MAX, TIERS } from "@shared/lib/verification/rules";
import type { BusinessTier, CheckKind } from "@shared/lib/types";
import { parseId, type FormLike, type Parsed } from "@/components/dashboard/schemas";

const text = (fd: FormLike, key: string): string => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

const kindSchema = z.enum(CHECK_KIND_ORDER as [CheckKind, ...CheckKind[]]);
const tierSchema = z.enum(TIERS as [BusinessTier, ...BusinessTier[]]);
const noteSchema = z.string().trim().max(NOTE_MAX, `Keep the note under ${NOTE_MAX} characters.`);

export function parseKind(raw: unknown): CheckKind | null {
  const r = kindSchema.safeParse(raw);
  return r.success ? r.data : null;
}

export function parseTier(raw: unknown): BusinessTier | null {
  const r = tierSchema.safeParse(raw);
  return r.success ? r.data : null;
}

// ---------- The owner sends evidence ----------

export interface SubmitCheckForm {
  kind: CheckKind;
  note: string;
  file: File | null; // null when the owner sent a note alone (allowed for references)
}

// From <input type="file" name="evidence"> and <textarea name="note">. The file is optional
// only for checks that a note can carry (references); the data layer checks the same.
export function parseSubmitCheckForm(fd: FormLike): Parsed<SubmitCheckForm> {
  const errors: Record<string, string> = {};
  const kind = parseKind(text(fd, "kind"));
  if (!kind) errors.kind = "Pick which check this is for.";

  const note = noteSchema.safeParse(text(fd, "note"));
  if (!note.success) errors.note = note.error.issues[0]?.message ?? "Check the note and try again.";

  const raw = fd.get("evidence");
  // A file input left empty sends a File with no name and no bytes.
  const picked = raw instanceof File && (raw.size > 0 || raw.name) ? raw : null;
  let file: File | null = null;
  if (picked) {
    const problem = evidenceProblem({ type: picked.type, size: picked.size });
    if (problem) errors.evidence = problem;
    else file = picked;
  } else if (kind && CHECK_KINDS[kind].fileRequired) {
    errors.evidence = `Attach your ${kindWord(kind)} as a photo or PDF.`;
  } else if (kind && note.success && !note.data) {
    errors.note = "Add the names and numbers here, or attach them as a photo or PDF.";
  }

  if (Object.keys(errors).length || !kind || !note.success) return { ok: false, errors };
  return { ok: true, value: { kind, note: note.data, file } };
}

// ---------- The team reviews a check ----------

export interface ReviewForm {
  checkId: string;
  status: "passed" | "failed";
  note: string;
}

// From the queue row: which check, Pass or Fail (the button that was pressed), and a note.
// A fail needs a note, because the owner reads it to know what to fix.
export function parseReviewForm(fd: FormLike): Parsed<ReviewForm> {
  const errors: Record<string, string> = {};
  const checkId = parseId(fd.get("checkId"));
  if (!checkId) errors.checkId = "We couldn't tell which check that was. Refresh the page and try again.";
  const rawStatus = text(fd, "status");
  const status = rawStatus === "passed" || rawStatus === "failed" ? rawStatus : null;
  if (!status) errors.status = "Choose Pass or Fail.";
  const note = noteSchema.safeParse(text(fd, "note"));
  if (!note.success) errors.note = note.error.issues[0]?.message ?? "Check the note and try again.";
  else if (status === "failed" && !note.data) errors.note = "Say what to fix, so the owner knows what to send next.";
  if (Object.keys(errors).length || !checkId || !status || !note.success) return { ok: false, errors };
  return { ok: true, value: { checkId, status, note: note.data } };
}

// ---------- The team sets a tier ----------

export interface TierForm {
  businessId: string;
  tier: BusinessTier;
}

export function parseTierForm(fd: FormLike): Parsed<TierForm> {
  const errors: Record<string, string> = {};
  const businessId = parseId(fd.get("businessId"));
  if (!businessId) errors.businessId = "We couldn't tell which business that was. Refresh the page and try again.";
  const tier = parseTier(text(fd, "tier"));
  if (!tier) errors.tier = "Pick a tier from the list.";
  if (!businessId || !tier) return { ok: false, errors };
  return { ok: true, value: { businessId, tier } };
}
