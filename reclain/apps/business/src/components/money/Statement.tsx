import { monthLabel, monthRange, type Statement as StatementData } from "@shared/lib/books";
import { ugx } from "@shared/lib/format";
import { formatDate } from "@shared/lib/time";

// The month's statement: every entry with what came in and went out of the money accounts
// (cash, mobile money, held by reClain) and the running balance. Prints as a plain table.
export function Statement({ statement: st, businessName, printedOn }: { statement: StatementData; businessName: string; printedOn: string }) {
  const money = (n: number) => (n ? ugx(n) : "");
  const { from, to } = monthRange(st.month);
  return (
    <div className="money-statement-body">
      <div className="money-print-head">
        <p className="eyebrow">Statement</p>
        <h2>{businessName}</h2>
        <p>
          {monthLabel(st.month)}. Printed {formatDate(printedOn)} from reClain Business. Balances cover cash in hand, mobile money and money held by reClain.
        </p>
      </div>

      {st.rows.length === 0 ? (
        <div className="empty money-empty">
          <b>Nothing in {monthLabel(st.month)}.</b>
          <p>Completed bookings and anything you record show up here as they happen.</p>
        </div>
      ) : (
        <table className="money-table">
          <caption className="sr-only">
            Statement for {monthLabel(st.month)}: {st.rows.length} {st.rows.length === 1 ? "entry" : "entries"}
          </caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">What</th>
              <th scope="col" className="money-num">
                In
              </th>
              <th scope="col" className="money-num">
                Out
              </th>
              <th scope="col" className="money-num">
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="money-row money-row-open">
              <td data-label="Date">{formatDate(from)}</td>
              <th scope="row">
                <span className="money-what">Opening balance</span>
                <span className="money-note muted">Carried over from the month before.</span>
              </th>
              <td className="money-num" data-label="In"></td>
              <td className="money-num" data-label="Out"></td>
              <td className="money-num money-bal" data-label="Balance">
                {ugx(st.opening)}
              </td>
            </tr>
            {st.rows.map(r => (
              <tr key={r.id} className={`money-row money-row-${r.kind}`}>
                <td data-label="Date">{formatDate(r.date)}</td>
                <th scope="row">
                  <span className="money-what">{r.what}</span>
                  {r.note && <span className="money-note muted">{r.note}</span>}
                </th>
                <td className="money-num money-in" data-label="In">
                  {money(r.in)}
                </td>
                <td className="money-num money-out" data-label="Out">
                  {money(r.out)}
                </td>
                <td className="money-num money-bal" data-label="Balance">
                  {ugx(r.balance)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="money-row money-row-close">
              <td data-label="Date">{formatDate(to)}</td>
              <th scope="row">
                <span className="money-what">Closing balance</span>
                <span className="money-note muted">Total in and out this month.</span>
              </th>
              <td className="money-num money-in" data-label="In">
                {money(st.totalIn)}
              </td>
              <td className="money-num money-out" data-label="Out">
                {money(st.totalOut)}
              </td>
              <td className="money-num money-bal" data-label="Balance">
                {ugx(st.closing)}
              </td>
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}
