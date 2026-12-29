import Link from "next/link";
import { Icon } from "@shared/components/Icon";
import { monthLabel, type MonthRefused, recentMonths, shiftMonth } from "@shared/lib/books";

// Which month the Money page shows. Links for the month before and after, and a plain GET form
// to jump further back, so it works without JavaScript and the address can be shared.
export function MonthPicker({ month, thisMonth, refused }: { month: string; thisMonth: string; refused: MonthRefused }) {
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const options = recentMonths(thisMonth, 24);
  if (!options.includes(month)) options.push(month);

  return (
    <div className="money-month money-noprint">
      <nav className="dash-day-nav" aria-label="Month">
        <Link className="icon-btn" href={`/money?month=${prev}`} aria-label={`Earlier: ${monthLabel(prev)}`}>
          <Icon name="left" />
        </Link>
        <h2 className="dash-day-label money-month-label">
          {month === thisMonth && <span className="dash-day-rel">This month</span>}
          <span>{monthLabel(month)}</span>
        </h2>
        {month < thisMonth ? (
          <Link className="icon-btn" href={`/money?month=${next}`} aria-label={`Later: ${monthLabel(next)}`}>
            <Icon name="right" />
          </Link>
        ) : (
          <span className="icon-btn" aria-hidden="true" style={{ visibility: "hidden" }}>
            <Icon name="right" />
          </span>
        )}
      </nav>
      <form method="get" action="/money" className="dash-day-form money-month-form">
        <div className="field">
          <label htmlFor="money-month">Jump to a month</label>
          <select key={month} id="money-month" name="month" defaultValue={month}>
            {options.map(m => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-ghost btn-sm">
          Show
        </button>
      </form>
      {refused && (
        <p className="notice notice-info money-notice" role="status">
          <Icon name="alert" />
          {refused === "future" ? <>That month hasn&rsquo;t happened yet, so here&rsquo;s this month instead.</> : <>That isn&rsquo;t a month we can show, so here&rsquo;s this month instead.</>}
        </p>
      )}
    </div>
  );
}
