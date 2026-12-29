// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  badgeFor,
  canSend,
  CHECK_KIND_ORDER,
  CHECK_KINDS,
  checkState,
  cleanNote,
  EVIDENCE_MAX_BYTES,
  evidencePath,
  evidenceProblem,
  highestTierAllowed,
  isEvidenceFiledUnder,
  kindWords,
  listWords,
  missingFor,
  newRequirementsFor,
  nextStep,
  queueOrder,
  requirementsFor,
  sortChecks,
  tierNeeding,
  tiersAllowed,
  tierStanding,
  TIERS,
} from "./rules";
import type { BusinessTier, CheckKind, CheckStatus } from "../types";

const check = (kind: CheckKind, status: CheckStatus = "passed", submittedAt = "2026-10-20T07:00:00.000Z") => ({ kind, status, submittedAt });
const passed = (...kinds: CheckKind[]) => kinds.map(k => check(k));

test("each tier needs the one below plus its own checks", () => {
  assert.deepEqual(requirementsFor("registered"), []);
  assert.deepEqual(requirementsFor("verified"), ["identity", "address", "references"]);
  assert.deepEqual(requirementsFor("guaranteed"), ["identity", "address", "references", "competence"]);
  assert.deepEqual(requirementsFor("certified"), ["identity", "address", "references", "competence", "registration", "certification"]);
  // Security firms must be registered companies before reClain stands behind their jobs.
  assert.deepEqual(requirementsFor("guaranteed", { security: true }), ["identity", "address", "references", "competence", "registration"]);
  assert.deepEqual(newRequirementsFor("guaranteed"), ["competence"]);
  assert.deepEqual(newRequirementsFor("guaranteed", { security: true }), ["competence", "registration"]);
  assert.deepEqual(newRequirementsFor("certified", { security: true }), ["certification"]);
  assert.equal(tierNeeding("registration"), "certified");
  assert.equal(tierNeeding("registration", { security: true }), "guaranteed");
  assert.equal(tierNeeding("identity"), "verified");
});

// What admin_set_business_tier demands (migration 20261016000013, with Certified's list from
// 20261016000014). The app must ask for at least this much, or it would offer a tier the
// database then refuses.
const SQL_NEEDS: Record<BusinessTier, (security: boolean) => CheckKind[]> = {
  registered: () => [],
  verified: () => ["identity", "references", "address"],
  guaranteed: s => ["identity", "references", "address", "competence", ...(s ? (["registration"] as CheckKind[]) : [])],
  certified: () => ["identity", "references", "address", "competence", "registration", "certification"],
};

test("the app never allows a tier the database would refuse", () => {
  for (const tier of TIERS) {
    for (const security of [false, true]) {
      const app = new Set(requirementsFor(tier, { security }));
      for (const k of SQL_NEEDS[tier](security)) assert.ok(app.has(k), `${tier} (security=${security}) must need ${k}`);
    }
  }
});

test("highestTierAllowed climbs only as far as the passed checks go", () => {
  assert.equal(highestTierAllowed([]), "registered");
  assert.equal(highestTierAllowed(passed("identity", "address")), "registered");
  assert.equal(highestTierAllowed(passed("identity", "address", "references")), "verified");
  // A submitted or failed check doesn't count.
  assert.equal(highestTierAllowed([...passed("identity", "address"), check("references", "submitted")]), "registered");
  assert.equal(highestTierAllowed([...passed("identity", "address"), check("references", "failed")]), "registered");
  assert.equal(highestTierAllowed(passed("identity", "address", "references", "competence")), "guaranteed");
  // Registration alone doesn't help a non-security business past Guaranteed...
  assert.equal(highestTierAllowed(passed("identity", "address", "references", "competence", "registration")), "guaranteed");
  // ...and a security firm without it stays Verified.
  assert.equal(highestTierAllowed(passed("identity", "address", "references", "competence"), { security: true }), "verified");
  assert.equal(highestTierAllowed(passed(...CHECK_KIND_ORDER)), "certified");
  assert.deepEqual(tiersAllowed(passed("identity", "address", "references")), ["registered", "verified"]);
  assert.deepEqual(tiersAllowed([]), ["registered"]);
  assert.deepEqual(missingFor("verified", passed("identity")), ["address", "references"]);
});

test("tierStanding says when the checks on file and the badge disagree", () => {
  assert.equal(tierStanding("verified", passed("identity", "address", "references")), "matches");
  assert.equal(tierStanding("registered", passed("identity", "address", "references")), "allows_more");
  // A failed check doesn't lower the badge by itself; the admin sees it.
  assert.equal(tierStanding("verified", [...passed("identity", "address"), check("references", "failed")]), "allows_less");
});

test("nextStep says what to send, what is waiting, and when the team has the ball", () => {
  const fresh = nextStep("registered", []);
  assert.equal(fresh.tier, "verified");
  assert.deepEqual(fresh.send, ["identity", "address", "references"]);
  assert.equal(fresh.text, "Send: ID, address and references to reach Verified.");

  const partly = nextStep("registered", [check("identity", "submitted"), check("address", "failed")]);
  assert.deepEqual(partly.send, ["address", "references"]);
  assert.deepEqual(partly.waiting, ["identity"]);
  assert.match(partly.text, /^Send: address and references/);

  const resend = nextStep("verified", [...passed("identity", "address", "references"), check("competence", "failed")]);
  assert.deepEqual(resend.send, ["competence"]);
  assert.equal(resend.text, "Send again: work check to reach Guaranteed.");

  const waiting = nextStep("verified", [...passed("identity", "address", "references"), check("competence", "submitted")]);
  assert.deepEqual(waiting.send, []);
  assert.deepEqual(waiting.waiting, ["competence"]);
  assert.match(waiting.text, /with the team/);

  const granted = nextStep("registered", passed("identity", "address", "references"));
  assert.equal(granted.tier, "verified");
  assert.match(granted.text, /already allow Verified/);

  const top = nextStep("certified", passed(...CHECK_KIND_ORDER));
  assert.equal(top.tier, null);

  const security = nextStep("verified", passed("identity", "address", "references"), { security: true });
  assert.deepEqual(security.send, ["competence", "registration"]);

  // The checks allow less than the badge held: work to keep it, not to climb past it.
  const keep = nextStep("guaranteed", passed("identity", "address", "references", "competence"), { security: true });
  assert.equal(keep.tier, "guaranteed");
  assert.deepEqual(keep.send, ["registration"]);
  assert.match(keep.text, /^Send: .* to keep Guaranteed\.$/);
  const keepAgain = nextStep("verified", [...passed("identity", "address"), check("references", "failed")]);
  assert.equal(keepAgain.tier, "verified");
  assert.equal(keepAgain.text, "Send again: references to keep Verified.");
});

test("badges never claim more than the checks behind them", () => {
  assert.equal(badgeFor("verified").meaning, "ID, address and references checked by reClain");
  assert.equal(badgeFor("registered").meaning, "Registered on reClain");
  assert.match(badgeFor("registered").promise, /haven't checked/);
  assert.match(badgeFor("guaranteed").promise, /stands behind the job/);
  assert.match(badgeFor("certified").meaning, /^Guaranteed, registered/);
  // The badge itself shows the label, so the meaning next to it doesn't say it again.
  for (const tier of TIERS) assert.ok(!badgeFor(tier).meaning.startsWith(badgeFor(tier).label + ":"), `${tier} meaning repeats its label`);
  for (const tier of TIERS) assert.equal(badgeFor(tier).tier, tier);
  // Every kind has words for the owner.
  for (const kind of CHECK_KIND_ORDER) {
    const info = CHECK_KINDS[kind];
    assert.equal(info.kind, kind);
    assert.ok(info.label && info.proves && info.upload && info.tip);
  }
});

test("check states and who may send", () => {
  assert.equal(checkState(undefined), "not_sent");
  assert.equal(checkState(check("identity", "submitted")), "waiting");
  assert.equal(checkState(check("identity", "passed")), "passed");
  assert.equal(checkState(check("identity", "failed")), "failed");
  assert.equal(canSend(undefined), true);
  assert.equal(canSend(check("identity", "failed")), true);
  assert.equal(canSend(check("identity", "submitted")), false);
  assert.equal(canSend(check("identity", "passed")), false);
});

test("evidence files: type, size and where they're filed", () => {
  assert.equal(evidenceProblem({ type: "image/jpeg", size: 1000 }), null);
  assert.equal(evidenceProblem({ type: "application/pdf", size: EVIDENCE_MAX_BYTES }), null);
  assert.match(evidenceProblem({ type: "application/pdf", size: EVIDENCE_MAX_BYTES + 1 })!, /over 8 MB/);
  assert.match(evidenceProblem({ type: "image/gif", size: 10 })!, /photo .* or a PDF/);
  assert.match(evidenceProblem({ type: "image/png", size: 0 })!, /empty/);
  assert.equal(evidencePath("biz-1", "identity", "chk-1", "image/jpeg"), "biz-1/identity/chk-1.jpg");
  assert.equal(evidencePath("biz-1", "address", "chk-2", "application/pdf", "k9x"), "biz-1/address/chk-2-k9x.pdf");
  assert.equal(isEvidenceFiledUnder("biz-1/identity/chk-1.jpg", "biz-1", "identity"), true);
  assert.equal(isEvidenceFiledUnder("biz-1/address/chk-1.jpg", "biz-1", "identity"), false);
  assert.equal(isEvidenceFiledUnder("biz-1/identity/", "biz-1", "identity"), false);
});

test("order and words", () => {
  const sorted = sortChecks([check("certification"), check("identity"), check("competence")]);
  assert.deepEqual(
    sorted.map(c => c.kind),
    ["identity", "competence", "certification"],
  );
  const queue = queueOrder([
    check("identity", "submitted", "2026-10-22T07:00:00.000Z"),
    check("address", "passed", "2026-10-01T07:00:00.000Z"),
    check("references", "submitted", "2026-10-21T07:00:00.000Z"),
  ]);
  assert.deepEqual(
    queue.map(c => c.kind),
    ["references", "identity"],
  );
  assert.equal(listWords(["id"]), "id");
  assert.equal(listWords(["id", "address"]), "id and address");
  assert.equal(listWords(["id", "address", "references"]), "id, address and references");
  assert.equal(kindWords(["identity", "competence"]), "ID and work check");
  assert.equal(cleanNote("  hello  "), "hello");
  assert.equal(cleanNote("x".repeat(600)).length, 500);
  assert.equal(cleanNote(null), "");
});
