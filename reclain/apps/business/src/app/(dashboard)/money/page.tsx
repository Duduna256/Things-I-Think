import "@/styles/money.css";
import type { Metadata } from "next";
import { FIRST_MONTH, monthLabel, monthOf, monthRange, parseMonthParam, statement, summarise } from "@shared/lib/books";
import { data } from "@shared/lib/data";
import { ugx } from "@shared/lib/format";
import { addDays, formatDate, localParts, todayLocal } from "@shared/lib/time";
import { MonthPicker } from "@/components/money/MonthPicker";
import { PrintButton } from "@/components/money/PrintButton";
import { SpendForm } from "@/components/money/SpendForm";
import { Statement } from "@/components/money/Statement";
import { getDashboard } from "../../_lib/context";

export const metadata: Metadata = { title: "Money" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
// How far back the spend form's date picker goes (record_spend() allows 366 days).
const SPEND_DAYS_BACK = 366;

export default async function MoneyPage({ searchParams }: Props) {
  const [{ business }, sp] = await Promise.all([getDashboard(), searchParams]);
  const today = todayLocal();
  const thisMonth = monthOf(today);
  const { month, refused } = parseMonthParam(one(sp.month), thisMonth);
  const { to } = monthRange(month);
  // Everything up to the end of the month: the cards and the statement's opening balance need
  // what came before it too.
  const [entries, payouts] = await Promise.all([data.books.listEntries(business.id, `${FIRST_MONTH}-01`, to), data.books.listPayouts(business.id)]);
  const sum = summarise(entries, month);
  const st = statement(entries, month);

  const cards: { label: string; amount: number; note: string; money?: boolean }[] = [
    { label: "Earned", amount: sum.earned, note: "Completed bookings this month." },
    { label: "Received in cash", amount: sum.receivedCash, note: "Paid to you at the job." },
    { label: "Received online", amount: sum.receivedOnline, note: "MoMo, Airtel Money and card, held by reClain." },
    { label: "reClain fees", amount: sum.fees, note: "Taken out of online payments once the job is done." },
    { label: "Spent", amount: sum.spent, note: "Wages, supplies, transport, rent and the rest." },
    { label: "Net for the month", amount: sum.net, note: "Earned, less fees and spending." },
    month === thisMonth
      ? { label: "reClain owes you", amount: sum.held, note: "held by reClain until your payout", money: true }
      : { label: "Held at month end", amount: sum.held, note: `what reClain held for you on ${formatDate(to)}`, money: true },
  ];

  return (
    <>
      <h1 className="page-title dash-title">
        Your <span className="em">money</span>
      </h1>
      <p className="dash-lede muted money-noprint">
        Every booking records itself here as it happens. Add what you spend and the month adds up by itself. Online payments are held by reClain until your
        payout; cash is yours the moment it&rsquo;s handed over.
      </p>

      <MonthPicker month={month} thisMonth={thisMonth} refused={refused} />

      <section className="money-cards money-noprint" aria-label={`${monthLabel(month)} in numbers`}>
        {cards.map(c => (
          <div key={c.label} className={`dash-stat money-card${c.money ? " dash-stat-money" : ""}${c.amount < 0 ? " is-minus" : ""}`}>
            <span className="dash-stat-label">{c.label}</span>
            <b className="display">{ugx(c.amount)}</b>
            <span className="muted">{c.note}</span>
          </div>
        ))}
      </section>

      <section className="dash-section money-statement" aria-labelledby="money-st-h">
        <div className="dash-section-head money-noprint">
          <div>
            <h2 id="money-st-h">Statement for {monthLabel(month)}</h2>
            <p className="muted">What came in, what went out, and the balance after each line.</p>
          </div>
          <PrintButton />
        </div>
        <Statement statement={st} businessName={business.name} printedOn={today} />
      </section>

      <section className="dash-section money-noprint" aria-labelledby="money-spend-h">
        <h2 id="money-spend-h" className="sr-only">
          Record spending or money in
        </h2>
        <SpendForm businessId={business.id} today={today} earliest={addDays(today, -SPEND_DAYS_BACK)} />
      </section>

      <section className="dash-section money-noprint" aria-labelledby="money-po-h">
        <div className="dash-section-head">
          <div>
            <h2 id="money-po-h">Payouts from reClain</h2>
            <p className="muted">The online money reClain held for you, sent to your mobile money.</p>
          </div>
        </div>
        {payouts.length === 0 ? (
          <div className="empty">
            <b>No payouts yet.</b>
            <p>
              Online payments are held by reClain until your payout.{" "}
              {month === thisMonth ? <>Right now that&rsquo;s {ugx(sum.held)}.</> : <>At the end of {monthLabel(month)} that was {ugx(sum.held)}.</>} Each payout shows up
              here with its reference once it&rsquo;s sent.
            </p>
          </div>
        ) : (
          <ul className="money-payouts">
            {payouts.map(p => (
              <li key={p.id} className="money-payout">
                <div className="money-payout-main">
                  <b>{ugx(p.amount)}</b>
                  <span className="muted">
                    For {formatDate(p.periodFrom)} to {formatDate(p.periodTo)}
                  </span>
                </div>
                <div className="money-payout-meta muted">
                  <span>Sent {formatDate(localParts(p.sentAt).date)}</span>
                  {p.reference && <span>Ref {p.reference}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
