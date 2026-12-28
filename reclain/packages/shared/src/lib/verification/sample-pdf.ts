// A one-page PDF with a title and a few lines: the stand-in evidence behind the demo's sample
// checks, so "View evidence" opens something real. Small enough to keep in memory, and built
// with correct byte offsets so every viewer accepts it. Pure, so it's unit-tested.

const esc = (s: string) => s.replace(/[\\()]/g, m => `\\${m}`).replace(/[^\x20-\x7e]/g, "?");
const bytes = (s: string) => Buffer.byteLength(s, "latin1");

export function samplePdf(title: string, lines: string[]): Uint8Array {
  const text = lines.map((l, i) => `${i ? "0 -18 Td " : ""}(${esc(l)}) Tj`).join(" ");
  const body = `BT /F1 20 Tf 72 760 Td (${esc(title)}) Tj ET\nBT /F1 12 Tf 72 724 Td ${text} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${bytes(body)} >>\nstream\n${body}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(bytes(out));
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = bytes(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
