import { test } from "node:test";
import assert from "node:assert/strict";
import { EVIDENCE_MAX_BYTES } from "@shared/lib/verification/rules";
import { parseReviewForm, parseSubmitCheckForm, parseTierForm } from "./schemas";

function form(entries: Record<string, string | File>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

const jpeg = (size = 1200, name = "id.jpg") => new File([new Uint8Array(size)], name, { type: "image/jpeg" });

test("a check with a photo and a note is accepted, and the note is trimmed", () => {
  const r = parseSubmitCheckForm(form({ kind: "identity", note: "  Front and back.  ", evidence: jpeg() }));
  assert.ok(r.ok);
  assert.equal(r.value.kind, "identity");
  assert.equal(r.value.note, "Front and back.");
  assert.equal(r.value.file?.name, "id.jpg");
});

test("most checks need a file; references can travel in the note", () => {
  const noFile = parseSubmitCheckForm(form({ kind: "identity", note: "" }));
  assert.ok(!noFile.ok);
  assert.match(noFile.errors.evidence, /Attach your ID/);
  // An empty file input sends a nameless, empty File: that's "no file", not "an empty file".
  const emptyInput = parseSubmitCheckForm(form({ kind: "address", note: "", evidence: new File([], "", { type: "application/octet-stream" }) }));
  assert.ok(!emptyInput.ok);
  assert.match(emptyInput.errors.evidence, /Attach your address/);
  const refsNote = parseSubmitCheckForm(form({ kind: "references", note: "Joy 0772 000 000, Sam 0701 000 000, Ann 0756 000 000" }));
  assert.ok(refsNote.ok);
  assert.equal(refsNote.value.file, null);
  const refsNothing = parseSubmitCheckForm(form({ kind: "references", note: "   " }));
  assert.ok(!refsNothing.ok);
  assert.match(refsNothing.errors.note, /names and numbers/);
});

test("the file must be a photo or PDF under 8 MB, and the kind must be real", () => {
  const gif = parseSubmitCheckForm(form({ kind: "identity", note: "", evidence: new File([new Uint8Array(10)], "id.gif", { type: "image/gif" }) }));
  assert.ok(!gif.ok);
  assert.match(gif.errors.evidence, /photo .* or a PDF/);
  const big = parseSubmitCheckForm(form({ kind: "identity", note: "", evidence: jpeg(EVIDENCE_MAX_BYTES + 1) }));
  assert.ok(!big.ok);
  assert.match(big.errors.evidence, /over 8 MB/);
  const pdf = parseSubmitCheckForm(form({ kind: "registration", note: "", evidence: new File([new Uint8Array(10)], "ursb.pdf", { type: "application/pdf" }) }));
  assert.ok(pdf.ok);
  const bad = parseSubmitCheckForm(form({ kind: "vibes", note: "", evidence: jpeg() }));
  assert.ok(!bad.ok);
  assert.ok(bad.errors.kind);
  const long = parseSubmitCheckForm(form({ kind: "identity", note: "x".repeat(501), evidence: jpeg() }));
  assert.ok(!long.ok);
  assert.match(long.errors.note, /under 500/);
});

test("a review needs a check id and Pass or Fail; a fail needs a note", () => {
  const pass = parseReviewForm(form({ checkId: "chk-1", status: "passed", note: "" }));
  assert.ok(pass.ok);
  assert.deepEqual(pass.value, { checkId: "chk-1", status: "passed", note: "" });
  const fail = parseReviewForm(form({ checkId: "chk-1", status: "failed", note: "" }));
  assert.ok(!fail.ok);
  assert.match(fail.errors.note, /what to fix/);
  const failWithNote = parseReviewForm(form({ checkId: "chk-1", status: "failed", note: " Photo is blurry. " }));
  assert.ok(failWithNote.ok);
  assert.equal(failWithNote.value.note, "Photo is blurry.");
  const odd = parseReviewForm(form({ checkId: "chk 1", status: "maybe", note: "" }));
  assert.ok(!odd.ok);
  assert.ok(odd.errors.checkId);
  assert.ok(odd.errors.status);
});

test("set tier takes a known business id and one of the four tiers", () => {
  const ok = parseTierForm(form({ businessId: "biz-braid-republic", tier: "verified" }));
  assert.ok(ok.ok);
  assert.deepEqual(ok.value, { businessId: "biz-braid-republic", tier: "verified" });
  const bad = parseTierForm(form({ businessId: "", tier: "platinum" }));
  assert.ok(!bad.ok);
  assert.ok(bad.errors.businessId);
  assert.ok(bad.errors.tier);
});
