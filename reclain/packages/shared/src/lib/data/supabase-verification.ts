import "server-only";
// Verification (supabase back end). Owners read and send their checks with their own client,
// so row security decides who may, and the guard_business_check trigger keeps a resend
// honest (back to submitted, evidence filed under <business>/<kind>/). Evidence lives in the
// private verification bucket and comes back as ten-minute signed links. The team's decisions
// go through admin_review_check and admin_set_business_tier; the app checks the tier rules
// first, because the database only asks for a subset of them.

import { randomUUID } from "node:crypto";
import { SECURITY_CATEGORY } from "../../config/site";
import { createClient } from "../supabase/server";
import { createAdminClient } from "../supabase/admin";
import {
  canSend,
  CHECK_KINDS,
  checkState,
  cleanNote,
  EVIDENCE_URL_SECONDS,
  evidencePath,
  evidenceProblem,
  highestTierAllowed,
  isEvidenceType,
  kindWord,
  kindWords,
  missingFor,
  sortChecks,
  tierAbove,
  TIERS,
} from "../verification/rules";
import type { BusinessCheck, UploadFile } from "../types";
import { DataError, fromPostgrest } from "./errors";
import type { VerificationSource } from "./source";
import { mapBusiness, must, uid, type Row } from "./supabase-core";

// Remove a file nothing points at (an upload whose check row was then refused). Best effort: a
// missing server key or a storage error leaves the file behind, which costs nothing but space.
async function removeOrphan(path: string): Promise<void> {
  try {
    const { error } = await createAdminClient().storage.from(BUCKET).remove([path]);
    if (error) console.warn("verification: couldn't remove an orphaned upload", path, error.message);
  } catch (e) {
    console.warn("verification: couldn't remove an orphaned upload", path, e instanceof Error ? e.message : e);
  }
}

const BUCKET = "verification";

export function mapCheck(r: Row): BusinessCheck {
  return {
    id: r.id,
    businessId: r.business_id,
    kind: r.kind,
    status: r.status,
    note: r.note ?? "",
    evidencePath: r.evidence_path ?? null,
    submittedAt: r.submitted_at,
    reviewedAt: r.reviewed_at ?? null,
    reviewNote: r.review_note ?? "",
  };
}

type Sb = Awaited<ReturnType<typeof createClient>>;

async function checksFor(sb: Sb, businessId: string): Promise<BusinessCheck[]> {
  const rows = await must<Row[]>(sb.from("business_checks").select("*").eq("business_id", businessId).order("submitted_at"));
  return sortChecks(rows.map(mapCheck));
}

// The trigger speaks for itself on a passed check ("This check has passed. Email us if
// something changed.", 42501); everything else gets a plain message here.
function checkError(error: { code?: string; message: string } | null): DataError {
  if (error?.code === "42501" && /^This check has passed/.test(error.message)) return new DataError("conflict", error.message);
  if (error?.code === "42501") return new DataError("forbidden", "Only the owner of this business can send its checks.");
  if (error?.code === "23505") return new DataError("conflict", "This check is already with the team. Refresh the page to see it.");
  return fromPostgrest(error, "We couldn't save that check. Try again.");
}

export const supabaseVerification: VerificationSource = {
  async listChecks(businessId) {
    await uid();
    const sb = await createClient();
    return checksFor(sb, businessId);
  },

  async submitCheck(input, file: UploadFile | null) {
    const info = CHECK_KINDS[input.kind];
    if (!info) throw new DataError("invalid", "That isn't one of the checks we do.");
    const note = cleanNote(input.note);
    if (file) {
      const problem = evidenceProblem({ type: file.type, size: file.bytes.byteLength });
      if (problem || !isEvidenceType(file.type)) throw new DataError("invalid", problem ?? "Send a photo (JPEG, PNG or WebP) or a PDF.");
    } else if (info.fileRequired) {
      throw new DataError("invalid", `Attach your ${kindWord(input.kind)} as a photo or PDF.`);
    } else if (!note) {
      throw new DataError("invalid", "Add the names and numbers in the note, or attach them as a photo or PDF.");
    }
    await uid();
    const sb = await createClient();

    // Row security hides other people's businesses, so a stranger's send reads as "not found".
    const biz = await must<Row>(sb.from("businesses").select("id").eq("id", input.businessId).maybeSingle(), "Business not found.");
    const { data: found, error: findError } = await sb.from("business_checks").select("*").eq("business_id", biz.id).eq("kind", input.kind).maybeSingle();
    if (findError) throw fromPostgrest(findError);
    const existing = found ? mapCheck(found) : null;
    if (existing && !canSend(existing)) {
      throw new DataError(
        "conflict",
        checkState(existing) === "passed" ? "This check has passed. Email us if something changed." : "This check is already with the team. We'll let you know when it's reviewed.",
      );
    }

    const id = existing?.id ?? randomUUID();
    let evidence = existing?.evidencePath ?? null;
    if (file && isEvidenceType(file.type)) {
      // The owner's own client uploads, so the bucket's policies decide. Owners may add files
      // but not replace them, so a resend gets a stamped name instead of overwriting.
      evidence = evidencePath(biz.id, input.kind, id, file.type, existing ? Date.now().toString(36) : undefined);
      const up = await sb.storage.from(BUCKET).upload(evidence, file.bytes, { contentType: file.type, upsert: false });
      if (up.error) {
        const denied = /not authorized|violates row-level security|permission/i.test(up.error.message);
        throw new DataError(denied ? "forbidden" : "unavailable", denied ? "Only the owner of this business can send its evidence." : "We couldn't upload that file. Check your connection and try again.");
      }
    }

    const row: Row = { business_id: biz.id, kind: input.kind, note, evidence_path: evidence, status: "submitted" };
    const q = existing ? sb.from("business_checks").update(row).eq("id", id).select("*").single() : sb.from("business_checks").insert({ id, ...row }).select("*").single();
    const { data, error } = await q;
    if (error || !data) {
      // Nothing points at the upload now. Owners may add files but never remove them (so the
      // evidence behind a passed check stays put), so the server tidies this one itself.
      if (evidence && evidence !== existing?.evidencePath) await removeOrphan(evidence);
      throw checkError(error);
    }
    return mapCheck(data);
  },

  // A ten-minute signed link. The storage policy only signs for the owner or an admin.
  async getEvidenceUrl(check) {
    if (!check.evidencePath) return null;
    await uid();
    const sb = await createClient();
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(check.evidencePath, EVIDENCE_URL_SECONDS);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  },

  async adminReviewCheck(checkId, status, note) {
    await uid();
    const sb = await createClient();
    const row = await must<Row>(sb.rpc("admin_review_check", { p_check: checkId, p_status: status, p_note: cleanNote(note) }), "Check not found.");
    return mapCheck(row);
  },

  async adminSetTier(businessId, tier) {
    if (!TIERS.includes(tier)) throw new DataError("invalid", "Unknown tier.");
    await uid();
    const sb = await createClient();
    const biz = mapBusiness(await must<Row>(sb.from("businesses").select("*").eq("id", businessId).maybeSingle(), "Business not found."));
    const checks = await checksFor(sb, biz.id);
    const security = biz.categoryId === SECURITY_CATEGORY;
    // The app's ladder is the real guard; the database asks for less and would let more through.
    if (tierAbove(tier, highestTierAllowed(checks, { security }))) {
      throw new DataError("invalid", `Not yet: ${kindWords(missingFor(tier, checks, { security }))} still to pass.`);
    }
    const row = await must<Row>(sb.rpc("admin_set_business_tier", { p_business: biz.id, p_tier: tier }), "Business not found.");
    return mapBusiness(row);
  },
};
