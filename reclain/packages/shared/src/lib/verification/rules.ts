// Verification tiers: the rules both back ends, the Server Actions and the screens share.
// Which checks each tier needs, how far the checks on file let a business go, what to send
// next, and what each badge honestly means. Pure (relative imports only), so it's unit-tested.
//
// The ladder: Registered (signed up) -> Verified (ID, address, references) -> Guaranteed
// (Verified plus a work check: reClain has seen their work) -> Certified (Guaranteed plus
// company registration and a trade certificate). admin_set_business_tier in the database
// asks for a subset of these, so the app is the stricter of the two and never allows a tier
// the database would refuse (asserted in rules.test.ts).

import type { BusinessCheck, BusinessTier, CheckKind } from "../types";

export const TIERS: readonly BusinessTier[] = ["registered", "verified", "guaranteed", "certified"];

// The order checks are listed in: the Verified ones first, then what each higher tier adds.
export const CHECK_KIND_ORDER: readonly CheckKind[] = ["identity", "address", "references", "competence", "registration", "certification"];

export const NOTE_MAX = 500; // matches the char_length checks on business_checks
export const EVIDENCE_MAX_BYTES = 8 * 1024 * 1024; // the verification bucket's limit
export const EVIDENCE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const EVIDENCE_URL_SECONDS = 10 * 60; // a signed evidence link lasts ten minutes

export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export interface CheckKindInfo {
  kind: CheckKind;
  label: string; // short, for pills and headings
  proves: string; // what passing it tells a customer
  upload: string; // what to send
  tip: string; // how to make it pass first time
  fileRequired: boolean; // false when a note alone can carry the evidence
}

export const CHECK_KINDS: Record<CheckKind, CheckKindInfo> = {
  identity: {
    kind: "identity",
    label: "ID",
    proves: "Who runs the business",
    upload: "A clear photo of the owner's national ID or passport, front and back.",
    tip: "Make sure all four corners, the photo and the ID number are easy to read.",
    fileRequired: true,
  },
  address: {
    kind: "address",
    label: "Address",
    proves: "Where you work from",
    upload: "A utility bill, tenancy agreement or LC1 letter that shows your business address.",
    tip: "The name and address on it should match your reClain page. If you work from home, your home address is fine.",
    fileRequired: true,
  },
  references: {
    kind: "references",
    label: "References",
    proves: "Customers who will vouch for you",
    upload: "Names and phone numbers of three recent customers, in the note or as a photo or PDF of the list.",
    tip: "Tell them to expect a call from reClain. We only ask whether the work was done well and on time.",
    fileRequired: false,
  },
  competence: {
    kind: "competence",
    label: "Work check",
    proves: "You do the job well",
    upload: "Photos of recent work, your portfolio, or a note asking for a trial job.",
    tip: "Before-and-after photos with the customer's area and the date work best. We may also arrange a short trial job.",
    fileRequired: true,
  },
  registration: {
    kind: "registration",
    label: "Registration",
    proves: "A registered company or trading licence",
    upload: "Your URSB certificate of incorporation or registration, or your KCCA trading licence.",
    tip: "The business name on it should match your reClain page. Security firms need this before their page is approved.",
    fileRequired: true,
  },
  certification: {
    kind: "certification",
    label: "Certificate",
    proves: "Trained in the trade or a member of a professional body",
    upload: "A trade certificate (DIT, UBTEB or a recognised school) or your professional body membership card.",
    tip: "Send the certificate for the services you offer most. One is enough.",
    fileRequired: true,
  },
};

// The checks a tier needs, all passed. A security (escort) business also needs its company
// registration for Guaranteed, since reClain only lists registered security firms there.
export function requirementsFor(tier: BusinessTier, opts: { security?: boolean } = {}): CheckKind[] {
  const verified: CheckKind[] = ["identity", "address", "references"];
  const guaranteed: CheckKind[] = [...verified, "competence", ...(opts.security ? (["registration"] as CheckKind[]) : [])];
  switch (tier) {
    case "registered":
      return [];
    case "verified":
      return verified;
    case "guaranteed":
      return guaranteed;
    case "certified":
      return [...new Set<CheckKind>([...guaranteed, "registration", "certification"])];
  }
}

// What a tier asks for beyond the tier below it.
export function newRequirementsFor(tier: BusinessTier, opts: { security?: boolean } = {}): CheckKind[] {
  const below = TIERS[TIERS.indexOf(tier) - 1];
  const had = new Set(below ? requirementsFor(below, opts) : []);
  return requirementsFor(tier, opts).filter(k => !had.has(k));
}

// The lowest tier that asks for this check.
export function tierNeeding(kind: CheckKind, opts: { security?: boolean } = {}): BusinessTier {
  return TIERS.find(t => requirementsFor(t, opts).includes(kind)) ?? "certified";
}

type CheckLike = Pick<BusinessCheck, "kind" | "status">;

export const passedKinds = (checks: CheckLike[]): Set<CheckKind> => new Set(checks.filter(c => c.status === "passed").map(c => c.kind));

// The checks a tier still needs, in list order.
export function missingFor(tier: BusinessTier, checks: CheckLike[], opts: { security?: boolean } = {}): CheckKind[] {
  const passed = passedKinds(checks);
  return requirementsFor(tier, opts).filter(k => !passed.has(k));
}

// The highest tier the passed checks allow. Every tier below it is allowed too.
export function highestTierAllowed(checks: CheckLike[], opts: { security?: boolean } = {}): BusinessTier {
  let best: BusinessTier = "registered";
  for (const tier of TIERS) {
    if (missingFor(tier, checks, opts).length === 0) best = tier;
    else break;
  }
  return best;
}

export function tiersAllowed(checks: CheckLike[], opts: { security?: boolean } = {}): BusinessTier[] {
  const top = TIERS.indexOf(highestTierAllowed(checks, opts));
  return TIERS.slice(0, top + 1);
}

export const tierAbove = (a: BusinessTier, b: BusinessTier): boolean => TIERS.indexOf(a) > TIERS.indexOf(b);

// Where a business stands against its badge: the checks on file may allow more than it has
// been granted (the team hasn't moved it up yet) or less (a check was failed or resent).
export function tierStanding(tier: BusinessTier, checks: CheckLike[], opts: { security?: boolean } = {}): "matches" | "allows_more" | "allows_less" {
  const allowed = highestTierAllowed(checks, opts);
  if (allowed === tier) return "matches";
  return tierAbove(allowed, tier) ? "allows_more" : "allows_less";
}

export type CheckState = "not_sent" | "waiting" | "passed" | "failed";

export function checkState(check: CheckLike | undefined | null): CheckState {
  if (!check) return "not_sent";
  if (check.status === "submitted") return "waiting";
  return check.status;
}

export const CHECK_STATE_LABEL: Record<CheckState, string> = {
  not_sent: "Not sent",
  waiting: "Waiting for review",
  passed: "Passed",
  failed: "Needs another look",
};

// Only a check that hasn't been sent, or one that failed, can be sent (again).
export const canSend = (check: CheckLike | undefined | null): boolean => {
  const state = checkState(check);
  return state === "not_sent" || state === "failed";
};

export interface NextStep {
  tier: BusinessTier | null; // the tier being worked towards; null at the top
  send: CheckKind[]; // what to send now (not sent, or failed)
  waiting: CheckKind[]; // sent and with the team
  text: string; // one or two plain sentences
}

// What the owner should do next: climb one tier, or, when the checks on file no longer back
// the badge they hold (a check failed, or moving into Security added one), keep it.
export function nextStep(tier: BusinessTier, checks: CheckLike[], opts: { security?: boolean } = {}): NextStep {
  const allowed = highestTierAllowed(checks, opts);
  // Granted below what the checks allow: nothing to send, the team moves the badge.
  if (tierAbove(allowed, tier)) {
    return { tier: allowed, send: [], waiting: [], text: `Your checks already allow ${badgeFor(allowed).label}. The team is updating your badge.` };
  }
  const keeping = tierAbove(tier, allowed);
  const next = keeping ? tier : TIERS[TIERS.indexOf(tier) + 1];
  if (!next) return { tier: null, send: [], waiting: [], text: "You're at the top of the ladder. Keep your details up to date and we'll be in touch if a check needs refreshing." };
  const byKind = new Map(checks.map(c => [c.kind, c]));
  const missing = missingFor(next, checks, opts);
  const send = missing.filter(k => canSend(byKind.get(k)));
  const waiting = missing.filter(k => checkState(byKind.get(k)) === "waiting");
  const label = badgeFor(next).label;
  if (!send.length && waiting.length) {
    return { tier: next, send, waiting, text: `Everything for ${label} is with the team. We'll let you know here once it's reviewed.` };
  }
  if (!send.length && !waiting.length) {
    return { tier: next, send, waiting, text: `Your checks allow ${label}. The team is updating your badge.` };
  }
  const names = kindWords(send);
  const resend = send.filter(k => checkState(byKind.get(k)) === "failed");
  const verb = resend.length === send.length ? "Send again" : "Send";
  return { tier: next, send, waiting, text: `${verb}: ${names} to ${keeping ? "keep" : "reach"} ${label}.` };
}

export interface Badge {
  tier: BusinessTier;
  label: string; // "Verified"
  meaning: string; // one line a customer reads next to the badge (the badge shows the label, so this doesn't repeat it)
  promise: string; // a sentence or two, for the owner and the venue page
}

// What each badge says, and no more than the checks behind it can back up.
export function badgeFor(tier: BusinessTier): Badge {
  switch (tier) {
    case "registered":
      return {
        tier,
        label: "Registered",
        meaning: "Registered on reClain",
        promise: "This business has an account on reClain. We haven't checked their ID or references yet.",
      };
    case "verified":
      return {
        tier,
        label: "Verified",
        meaning: "ID, address and references checked by reClain",
        promise: "reClain has seen the owner's ID, confirmed where they work from and spoken to their customer references.",
      };
    case "guaranteed":
      return {
        tier,
        label: "Guaranteed",
        meaning: "Verified, and reClain has seen their work",
        promise:
          "Everything in Verified, plus reClain has seen their work (a trial job or portfolio, with customer references). reClain stands behind the job: if it goes wrong, we help put it right.",
      };
    case "certified":
      return {
        tier,
        label: "Certified",
        meaning: "Guaranteed, registered and holds a trade certificate",
        promise: "Everything in Guaranteed, plus a registered company or trading licence and a trade certificate or professional body membership, all checked by reClain.",
      };
  }
}

// ---------- Evidence files ----------

export function isEvidenceType(type: string): type is EvidenceType {
  return (EVIDENCE_TYPES as readonly string[]).includes(type);
}

// What's wrong with this file as evidence, or null when it's fine.
export function evidenceProblem(file: { type: string; size: number }): string | null {
  if (!file.size) return "That file is empty. Pick a photo or PDF.";
  if (!isEvidenceType(file.type)) return "Send a photo (JPEG, PNG or WebP) or a PDF.";
  if (file.size > EVIDENCE_MAX_BYTES) return "That file is over 8 MB. Take a smaller photo or compress the PDF.";
  return null;
}

export function evidenceExtension(type: EvidenceType): "jpg" | "png" | "webp" | "pdf" {
  switch (type) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
  }
}

// Where evidence is filed: <business>/<kind>/<check>[-<stamp>].<ext>, which is what the
// guard_business_check trigger and the storage policies look at. A resend carries a stamp
// because owners may add files to the bucket but not replace them.
export function evidencePath(businessId: string, kind: CheckKind, checkId: string, type: EvidenceType, stamp?: string): string {
  const name = stamp ? `${checkId}-${stamp}` : checkId;
  return `${businessId}/${kind}/${name}.${evidenceExtension(type)}`;
}

export function isEvidenceFiledUnder(path: string, businessId: string, kind: CheckKind): boolean {
  const folder = `${businessId}/${kind}/`;
  return path.startsWith(folder) && path.length > folder.length;
}

// ---------- Order and words ----------

// A note trimmed to what the database accepts.
export function cleanNote(note: string | undefined | null): string {
  return (note ?? "").trim().slice(0, NOTE_MAX);
}

// Checks in ladder order (ID, address, references, work check, registration, certificate).
export function sortChecks<T extends Pick<BusinessCheck, "kind">>(checks: T[]): T[] {
  return [...checks].sort((a, b) => CHECK_KIND_ORDER.indexOf(a.kind) - CHECK_KIND_ORDER.indexOf(b.kind));
}

// The team's queue: whatever is waiting, oldest first, so nobody waits longest.
export function queueOrder<T extends Pick<BusinessCheck, "status" | "submittedAt">>(checks: T[]): T[] {
  return checks.filter(c => c.status === "submitted").sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

// A check's name inside a sentence: "ID" stays capitals, the rest go lowercase.
export const kindWord = (kind: CheckKind): string => (CHECK_KINDS[kind].label === "ID" ? "ID" : CHECK_KINDS[kind].label.toLowerCase());

// "ID, address and references".
export const kindWords = (kinds: CheckKind[]): string => listWords(kinds.map(kindWord));

// "a", "a and b", "a, b and c".
export function listWords(words: string[]): string {
  const list = words.map(w => w.trim()).filter(Boolean);
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}
