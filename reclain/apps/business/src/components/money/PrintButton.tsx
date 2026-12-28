"use client";

// Prints the page: the print styles in money.css keep only the statement.
export function PrintButton() {
  return (
    <button type="button" className="btn btn-ghost btn-sm money-noprint" onClick={() => window.print()}>
      Print or save as PDF
    </button>
  );
}
