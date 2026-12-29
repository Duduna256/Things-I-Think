import "@/styles/dashboard.css";
import "@/styles/verification.css";
import type { Metadata } from "next";
import Link from "next/link";
import { SECURITY_CATEGORY, site } from "@shared/config/site";
import { Icon } from "@shared/components/Icon";
import { TierBadge } from "@shared/components/TierBadge";
import { ToastProvider } from "@shared/components/Toast";
import { requireAdmin } from "@shared/lib/auth";
import { data } from "@shared/lib/data";
import { formatInstant } from "@shared/lib/time";
import type { Business, BusinessCheck } from "@shared/lib/types";
import { badgeFor, CHECK_KINDS, highestTierAllowed, passedKinds, queueOrder, tiersAllowed, tierStanding } from "@shared/lib/verification/rules";
import { AdminNav } from "@/components/admin/AdminNav";
import { ReviewCheck } from "@/components/verification/ReviewCheck";
import { SetTier } from "@/components/verification/SetTier";

export const metadata: Metadata = { title: "Verification", robots: { index: false, follow: false } };

interface QueueItem {
  check: BusinessCheck;
  business: Business;
  evidenceUrl: string | null;
}

export default async function AdminVerificationPage() {
  await requireAdmin();
  const businesses = await data.listBusinessesForAdmin();
  // One list per business: the data source has no cross-business query, which is fine at this
  // scale. A failed read surfaces as the error screen rather than as "no checks on file".
  const lists: BusinessCheck[][] = await Promise.all(businesses.map(b => data.verification.listChecks(b.id)));
  const checksOf = new Map(businesses.map((b, i) => [b.id, lists[i]]));
  const byId = new Map(businesses.map(b => [b.id, b]));

  // The queue: everything waiting, oldest first, with a short-lived link to its evidence.
  const waiting = queueOrder(lists.flat());
  const queue: QueueItem[] = await Promise.all(
    waiting.map(async check => ({
      check,
      business: byId.get(check.businessId)!,
      evidenceUrl: check.evidencePath ? await data.verification.getEvidenceUrl(check).catch(() => null) : null,
    })),
  );

  // Badges: live businesses first, then by name.
  const rows = [...businesses].sort((a, b) => Number(b.status === "published") - Number(a.status === "published") || a.name.localeCompare(b.name));

  return (
    <ToastProvider>
      <div className="wrap page dash">
        <p className="eyebrow">Admin</p>
        <AdminNav current="/admin/verification" />
        <h1 className="page-title dash-title">
          Verification <span className="em">checks</span>
        </h1>
        <p className="dash-lede muted">
          Look at each piece of evidence and pass or fail it. When a business has passed everything a tier needs, grant the tier below.
          Badges promise customers exactly what was checked, so pass nothing you haven&apos;t seen.
        </p>

        <section className="dash-section" aria-labelledby="ver-queue-h">
          <div className="dash-section-head">
            <div>
              <h2 id="ver-queue-h">Waiting for review</h2>
              <p className="muted">{queue.length ? `${queue.length} ${queue.length === 1 ? "check" : "checks"}, oldest first.` : "Nothing waiting."}</p>
            </div>
          </div>
          {queue.length === 0 ? (
            <div className="empty">
              <b>The queue is empty.</b>
              <p>Checks land here when an owner sends evidence from their Verification page.</p>
            </div>
          ) : (
            <table className="adm-table ver-queue">
              <thead>
                <tr>
                  <th scope="col">Business</th>
                  <th scope="col">Check</th>
                  <th scope="col">Owner&apos;s note</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Decision</th>
                </tr>
              </thead>
              <tbody>
                {queue.map(({ check, business, evidenceUrl }) => {
                  const info = CHECK_KINDS[check.kind];
                  const isData = evidenceUrl?.startsWith("data:") ?? false;
                  return (
                    <tr key={check.id}>
                      <th scope="row">
                        <div className="adm-name-text">
                          <Link href={`${site.customerUrl}/v/${business.slug}`}>{business.name}</Link>
                          <small className="muted">Sent {formatInstant(check.submittedAt)}</small>
                          {business.categoryId === SECURITY_CATEGORY && <small className="adm-check">Security: registration needed before approval.</small>}
                        </div>
                      </th>
                      <td data-label="Check">
                        <div className="ver-cell">
                          <b className="ver-kind">{info.label}</b>
                          <small className="muted ver-lookfor">Look for: {info.upload}</small>
                        </div>
                      </td>
                      <td data-label="Note">
                        <div className="ver-cell">{check.note ? <span className="ver-owner-note">{check.note}</span> : <span className="muted">No note.</span>}</div>
                      </td>
                      <td data-label="Evidence">
                        {evidenceUrl ? (
                          // Browsers refuse to navigate a tab to a data: URL, so the demo's copy downloads instead.
                          <a
                            className="btn btn-ghost btn-sm ver-evidence"
                            href={evidenceUrl}
                            target={isData ? undefined : "_blank"}
                            rel="noopener"
                            download={isData ? (check.evidencePath?.split("/").pop() ?? `${business.slug}-${check.kind}`) : undefined}
                          >
                            <Icon name="eye" />
                            View evidence
                            <span className="sr-only"> for {business.name}&apos;s {info.label.toLowerCase()} check{isData ? " (downloads)" : " (opens in a new tab)"}</span>
                          </a>
                        ) : check.evidencePath ? (
                          <span className="muted">Couldn&apos;t load the file. Refresh the page.</span>
                        ) : (
                          <span className="muted">No file. {check.note ? "Read the note." : ""}</span>
                        )}
                      </td>
                      <td className="adm-actions ver-decide">
                        <ReviewCheck checkId={check.id} businessName={business.name} kindLabel={info.label} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section className="dash-section" aria-labelledby="ver-badges-h">
          <div className="dash-section-head">
            <div>
              <h2 id="ver-badges-h">Badges</h2>
              <p className="muted">Only tiers the passed checks allow are offered. A business can always be moved back down.</p>
            </div>
          </div>
          <table className="adm-table ver-badges">
            <thead>
              <tr>
                <th scope="col">Business</th>
                <th scope="col">Checks passed</th>
                <th scope="col">Badge</th>
                <th scope="col">Set tier</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(b => {
                const checks = checksOf.get(b.id) ?? [];
                const security = b.categoryId === SECURITY_CATEGORY;
                const passed = passedKinds(checks);
                const allowed = tiersAllowed(checks, { security });
                const top = highestTierAllowed(checks, { security });
                const standing = tierStanding(b.tier, checks, { security });
                return (
                  <tr key={b.id}>
                    <th scope="row">
                      <div className="adm-name-text">
                        <Link href={`${site.customerUrl}/v/${b.slug}`}>
                          {b.name}
                          {b.status !== "published" && <span className="sr-only"> (not live)</span>}
                        </Link>
                        <small className="muted">{b.status === "published" ? "Live" : `Not live (${b.status})`}{security ? " · Security" : ""}</small>
                      </div>
                    </th>
                    <td data-label="Passed">
                      {passed.size ? (
                        <ul className="ver-passed" aria-label={`Checks ${b.name} has passed`}>
                          {[...passed].map(k => (
                            <li key={k} className="pill pill-ok">
                              {CHECK_KINDS[k].label}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="muted">None yet</span>
                      )}
                    </td>
                    <td data-label="Badge">
                      <div className="ver-badge-cell">
                        <TierBadge tier={b.tier} size="sm" />
                        {b.tier === "registered" && <span className="muted">Registered</span>}
                        {standing === "allows_more" && <small className="ver-standing is-more">Checks allow {badgeFor(top).label}.</small>}
                        {standing === "allows_less" && <small className="ver-standing is-less">Checks on file only allow {badgeFor(top).label}.</small>}
                      </div>
                    </td>
                    <td className="adm-actions ver-set">
                      <SetTier businessId={b.id} businessName={b.name} current={b.tier} allowed={allowed} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
    </ToastProvider>
  );
}
