import "server-only";
// Verification (demo back end): checks in memory, evidence as bytes in the demo file store.
// It follows the same rules as guard_business_check, admin_review_check and
// admin_set_business_tier in the database, so the app behaves the same either way.

import { SECURITY_CATEGORY } from "../../config/site";
import {
  canSend,
  CHECK_KINDS,
  checkState,
  cleanNote,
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
import { samplePdf } from "../verification/sample-pdf";
import type { Business, BusinessCheck, CheckKind, UploadFile } from "../types";
import { db, me, newId, now, owns } from "./demo-store";
import { DataError } from "./errors";
import type { VerificationSource } from "./source";

const isSecurity = (b: Business) => b.categoryId === SECURITY_CATEGORY;

function business(id: string): Business {
  const b = db().businesses.find(x => x.id === id);
  if (!b) throw new DataError("not_found", "Business not found.");
  return b;
}

// The owner of the business, or an admin. Anyone else reads "not found", like row security.
async function visible(businessId: string): Promise<Business> {
  const user = await me();
  if (!owns(user, businessId)) throw new DataError("not_found", "Business not found.");
  return business(businessId);
}

async function admin() {
  const user = await me();
  if (!user.isAdmin) throw new DataError("forbidden", "Admins only.");
  return user;
}

const checksFor = (businessId: string) => sortChecks(db().checks.filter(c => c.businessId === businessId));

// ---------- Sample checks ----------
// Seeded the first time anyone reads a check, so the admin queue and the badges have
// something to show. Matches the sample tiers in demo-store.ts: Nile Nails has sent its ID
// and is waiting; The Braid Republic (Verified) has passed the Verified three; Guardline
// (Guaranteed, a security firm) has those plus its work check and registration; Kneaded
// (Certified) has all six.

const SEED_PREFIX = "chk-seed-";
const DAY = 86_400_000;

type Seed = { businessId: string; kinds: CheckKind[]; status: "submitted" | "passed"; daysAgo: number; note?: string };
const SEEDS: Seed[] = [
  { businessId: "biz-nile-nails", kinds: ["identity"], status: "submitted", daysAgo: 1, note: "National ID, front and back. The studio is at Plot 12, Ntinda Shopping Centre." },
  { businessId: "biz-braid-republic", kinds: ["identity", "address", "references"], status: "passed", daysAgo: 40 },
  { businessId: "biz-guardline", kinds: ["identity", "address", "references", "competence", "registration"], status: "passed", daysAgo: 55 },
  { businessId: "biz-kneaded", kinds: ["identity", "address", "references", "competence", "registration", "certification"], status: "passed", daysAgo: 70 },
];

function seedChecks() {
  const s = db();
  if (s.checks.some(c => c.id.startsWith(SEED_PREFIX))) return;
  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();
  for (const seed of SEEDS) {
    const biz = s.businesses.find(b => b.id === seed.businessId);
    if (!biz) continue;
    seed.kinds.forEach((kind, i) => {
      const id = `${SEED_PREFIX}${biz.slug}-${kind}`;
      const path = evidencePath(biz.id, kind, id, "application/pdf");
      s.files[path] = {
        type: "application/pdf",
        bytes: samplePdf(`${CHECK_KINDS[kind].label} evidence`, [biz.name, `Sample ${CHECK_KINDS[kind].label.toLowerCase()} document for the demo.`, "Nothing here is real."]),
      };
      const submittedAt = at(seed.daysAgo + i);
      s.checks.push({
        id,
        businessId: biz.id,
        kind,
        status: seed.status,
        note: seed.note ?? "",
        evidencePath: path,
        submittedAt,
        reviewedAt: seed.status === "passed" ? at(seed.daysAgo + i - 1) : null,
        reviewNote: seed.status === "passed" ? "Checked and matches the page." : "",
      });
    });
  }
}

// ---------- The source ----------

export const demoVerification: VerificationSource = {
  async listChecks(businessId) {
    seedChecks();
    await visible(businessId);
    return checksFor(businessId).map(c => ({ ...c }));
  },

  async submitCheck(input, file: UploadFile | null) {
    seedChecks();
    const biz = await visible(input.businessId);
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

    const existing = db().checks.find(c => c.businessId === biz.id && c.kind === input.kind);
    if (existing && !canSend(existing)) {
      throw new DataError(
        "conflict",
        checkState(existing) === "passed" ? "This check has passed. Email us if something changed." : "This check is already with the team. We'll let you know when it's reviewed.",
      );
    }
    const id = existing?.id ?? newId("chk");
    let evidence = existing?.evidencePath ?? null;
    if (file && isEvidenceType(file.type)) {
      // A resend gets its own file name, as it does in the bucket (owners add, never replace).
      evidence = evidencePath(biz.id, input.kind, id, file.type, existing ? Date.now().toString(36) : undefined);
      db().files[evidence] = { type: file.type, bytes: new Uint8Array(file.bytes) };
    }
    // What guard_business_check does: back to submitted, fresh timestamps, review wiped.
    const check: BusinessCheck = {
      id,
      businessId: biz.id,
      kind: input.kind,
      status: "submitted",
      note,
      evidencePath: evidence,
      submittedAt: now(),
      reviewedAt: null,
      reviewNote: "",
    };
    if (existing) Object.assign(existing, check);
    else db().checks.push(check);
    return { ...check };
  },

  // A data URL: the whole file, which the demo keeps in memory anyway.
  async getEvidenceUrl(check) {
    seedChecks();
    await visible(check.businessId);
    if (!check.evidencePath) return null;
    const file = db().files[check.evidencePath];
    if (!file) return null;
    return `data:${file.type};base64,${Buffer.from(file.bytes).toString("base64")}`;
  },

  async adminReviewCheck(checkId, status, note) {
    seedChecks();
    await admin();
    if (!["passed", "failed", "submitted"].includes(status)) throw new DataError("invalid", "A check is passed, failed or still submitted.");
    const check = db().checks.find(c => c.id === checkId);
    if (!check) throw new DataError("not_found", "Check not found.");
    check.status = status;
    check.reviewedAt = now();
    check.reviewNote = cleanNote(note);
    return { ...check };
  },

  // Grant a tier. Each tier needs its checks passed; a business can always be moved back down.
  async adminSetTier(businessId, tier) {
    seedChecks();
    await admin();
    if (!TIERS.includes(tier)) throw new DataError("invalid", "Unknown tier.");
    const biz = business(businessId);
    const checks = checksFor(biz.id);
    const security = isSecurity(biz);
    if (tierAbove(tier, highestTierAllowed(checks, { security }))) {
      throw new DataError("invalid", `Not yet: ${kindWords(missingFor(tier, checks, { security }))} still to pass.`);
    }
    biz.tier = tier;
    return { ...biz };
  },
};
