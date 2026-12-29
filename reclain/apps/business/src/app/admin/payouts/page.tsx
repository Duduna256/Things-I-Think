import "@/styles/dashboard.css";
import "@/styles/money.css";
import type { Metadata } from "next";
import Link from "next/link";
import { site } from "@shared/config/site";
import { requireAdmin } from "@shared/lib/auth";
import { balanceOf, FIRST_MONTH, monthOf, monthRange, shiftMonth } from "@shared/lib/books";
import { data } from "@shared/lib/data";
import { ugx } from "@shared/lib/format";
import { formatDate, localParts, todayLocal } from "@shared/lib/time";
import { Cover } from "@shared/components/Cover";
import { ToastProvider } from "@shared/components/Toast";
import { AdminNav } from "@/components/admin/AdminNav";
import { PayoutRecorder } from "@/components/money/PayoutRecorder";

export const metadata: Metadata = { title: "Payouts", robots: { index: false, follow: false } };

export default async function AdminPayoutsPage() {
  await requireAdmin();
  const today = todayLocal();
  // Every business, not only the live ones: a suspended business is still owed what reClain
  // holds for it. Admins read every business's books under row security, so the usual client
  // is enough.
  const businesses = await data.listBusinessesForAdmin();
  const all = await Promise.all(
    businesses.map(async business => {
      const [entries, payouts] = await Promise.all([data.books.listEntries(business.id, `${FIRST_MONTH}-01`, today), data.books.listPayouts(business.id)]);
      return { business, held: balanceOf(entries, ["1200"]), payouts };
    }),
  );
  const rows = all.filter(r => r.business.status === "published" || r.held !== 0 || r.payouts.length > 0);
  rows.sort((a, b) => b.held - a.held || a.business.name.localeCompare(b.business.name));
  const totalHeld = all.reduce((s, r) => s + r.held, 0);
  // The usual payout covers last month.
  const lastMonth = monthRange(shiftMonth(monthOf(today), -1));

  return (
    <ToastProvider>
      <div className="wrap page dash">
        <p className="eyebrow">Admin</p>
        <AdminNav current="/admin/payouts" />
        <h1 className="page-title dash-title">
          Payouts to <span className="em">businesses</span>
        </h1>
        <p className="dash-lede muted">
          Online payments sit with {site.shortName} until they&rsquo;re paid out. This is what each business is owed right now, after fees and refunds,
          whether or not its page is live. Send the money, then record it here with the transaction id so their books match.
        </p>

        <section className="money-cards money-cards-admin" aria-label="Across every business">
          <div className="dash-stat dash-stat-money money-card">
            <span className="dash-stat-label">Held in all</span>
            <b className="display">{ugx(totalHeld)}</b>
            <span className="muted">
              owed to {rows.filter(r => r.held > 0).length} {rows.filter(r => r.held > 0).length === 1 ? "business" : "businesses"}
            </span>
          </div>
        </section>

        <section className="dash-section" aria-labelledby="po-h">
          <h2 id="po-h" className="sr-only">
            Businesses: {rows.length}
          </h2>
          {rows.length === 0 ? (
            <div className="empty">
              <b>Nothing to pay out yet.</b>
              <p>Approve a business from the Approvals tab; once it takes online payments its balance shows up here.</p>
            </div>
          ) : (
            <table className="adm-table money-admin-table">
              <thead>
                <tr>
                  <th scope="col">Business</th>
                  <th scope="col">Held by {site.shortName}</th>
                  <th scope="col">Last payout</th>
                  <th scope="col">Record a payout</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ business: b, held, payouts }) => {
                  const last = payouts[0];
                  return (
                    <tr key={b.id}>
                      <th scope="row">
                        <div className="adm-name">
                          <Cover palette={b.palette} word={b.coverWord} imageUrl={b.imageUrl} className="dash-mini" />
                          <div className="adm-name-text">
                            <Link href={`${site.customerUrl}/v/${b.slug}`}>{b.name}</Link>
                            {b.status !== "published" && <small className="muted">Not live ({b.status.replace("_", " ")})</small>}
                            {payouts.length > 0 && (
                              <small className="muted">
                                {payouts.length} {payouts.length === 1 ? "payout" : "payouts"} so far, {ugx(payouts.reduce((s, p) => s + p.amount, 0))} in all.
                              </small>
                            )}
                          </div>
                        </div>
                      </th>
                      <td data-label="Held" className="money-held">
                        <b>{ugx(held)}</b>
                      </td>
                      <td data-label="Last payout">
                        {last ? (
                          <>
                            {ugx(last.amount)} on {formatDate(localParts(last.sentAt).date)}
                            {last.reference && <small className="muted money-ref"> Ref {last.reference}</small>}
                          </>
                        ) : (
                          <span className="muted">None yet</span>
                        )}
                      </td>
                      <td className="adm-actions money-admin-form">
                        <PayoutRecorder businessId={b.id} name={b.name} held={held} periodFrom={lastMonth.from} periodTo={lastMonth.to} today={today} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </ToastProvider>
  );
}
