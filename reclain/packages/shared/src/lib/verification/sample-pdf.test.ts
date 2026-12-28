import { test } from "node:test";
import assert from "node:assert/strict";
import { samplePdf } from "./sample-pdf";

test("samplePdf writes a well-formed one-page PDF whose xref offsets point at each object", () => {
  const pdf = Buffer.from(samplePdf("ID (evidence)", ["The Braid Republic", "Nothing here is real \\ or (official).", "Kampala"]));
  const text = pdf.toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4\n"));
  assert.ok(text.endsWith("%%EOF\n"));
  assert.match(text, /\/Count 1/);
  // The parentheses and backslash in the words are escaped, so the text stays one string.
  assert.match(text, /\(ID \\\(evidence\\\)\) Tj/);
  assert.match(text, /Nothing here is real \\\\ or \\\(official\\\)\./);
  // startxref points at the xref table, and each entry points at "<n> 0 obj".
  const startxref = Number(/startxref\n(\d+)\n/.exec(text)![1]);
  assert.equal(text.slice(startxref, startxref + 4), "xref");
  const entries = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  assert.equal(entries.length, 5);
  entries.forEach((offset, i) => assert.equal(text.slice(offset, offset + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  // The stream length matches the stream.
  const [, length, stream] = /\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/.exec(text)!;
  assert.equal(Buffer.byteLength(stream, "latin1"), Number(length));
  assert.ok(pdf.byteLength < 2048, "stays small");
});
