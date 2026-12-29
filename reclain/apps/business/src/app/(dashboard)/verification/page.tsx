import "@/styles/verification.css";
import type { Metadata } from "next";
import { SECURITY_CATEGORY } from "@shared/config/site";
import { TierBadge } from "@shared/components/TierBadge";
import { Icon } from "@shared/components/Icon";
import { data } from "@shared/lib/data";
import { badgeFor, CHECK_KINDS, checkState, missingFor, newRequirementsFor, nextStep, TIERS, tierAbove, tierStanding } from "@shared/lib/verification/rules";
import { VerificationChecks } from "@/components/verification/VerificationChecks";
import { getDashboardDetail } from "../../_lib/context";

export const metadata: Metadata = { title: "Verification" };

export default async function VerificationPage() {
  const { detail } = await getDashboardDetail();
  const checks = await data.verification.listChecks(detail.id);
  const security = detail.categoryId === SECURITY_CATEGORY;
  const byKind = new Map(checks.map(c => [c.kind, c]));
  const badge = badgeFor(detail.tier);
  const step = nextStep(detail.tier, checks, { security });
  const standing = tierStanding(detail.tier, checks, { security });
  // When the checks on file allow less than the badge held: a check failed, or one was never
  // sent (moving into Security adds registration to Guaranteed).
  const shortfall = missingFor(detail.tier, checks, { security });
  const shortfallFailed = shortfall.some(k => checkState(byKind.get(k)) === "failed");
  const shortfallWaiting = shortfall.length > 0 && shortfall.every(k => checkState(byKind.get(k)) === "waiting");

  return (
    <>
      <h1 className="page-title dash-title">
        Your <span className="em">badge</span>
      </h1>
      <p className="dash-lede muted">
        Customers see how far the reClain team has checked you. Each check is one thing to send; the team reviews it and your badge
        moves up when everything a tier needs has passed.
      </p>

      <section className="card ver-current" aria-labelledby="ver-current-h">
        <h2 id="ver-current-h" className="sr-only">
          Your badge now
        </h2>
        <div className="ver-current-badge">
          <TierBadge tier={detail.tier} size="md" />
          {detail.tier !== "registered" && <span className="ver-meaning">{badge.meaning}</span>}
        </div>
        <p className="ver-promise">{badge.promise}</p>
        <p className="ver-next">
          <Icon name="arrow" />
          <span>{step.text}</span>
        </p>
        {standing === "allows_less" && (
          <p className="notice notice-warn ver-notice" role="status">
            <Icon name="alert" />
            <span>
              {shortfallWaiting
                ? "A check behind your badge is with the team. Your badge stays while they review it."
                : shortfallFailed
                  ? "A check behind your badge needs another look. Your badge stays while you send it again; the team may move it down if it isn't sorted."
                  : "Your badge now needs a check you haven't sent yet. Your badge stays while you send it; the team may move it down if it isn't sorted."}
            </span>
          </p>
        )}
      </section>

      {security && (
        <p className="notice notice-info ver-notice" role="note">
          <Icon name="shield" />
          <span>
            Security businesses must be registered companies. Your registration check is needed before your page is approved, and before
            reClain stands behind a job as Guaranteed.
          </span>
        </p>
      )}

      <section className="dash-section" aria-labelledby="ver-ladder-h">
        <h2 id="ver-ladder-h">The ladder</h2>
        <ol className="ver-ladder">
          {TIERS.map(tier => {
            const b = badgeFor(tier);
            const adds = newRequirementsFor(tier, { security });
            const reached = !tierAbove(tier, detail.tier);
            const current = tier === detail.tier;
            return (
              <li key={tier} className={`ver-rung ver-rung-${tier}${reached ? " is-reached" : ""}${current ? " is-current" : ""}`} aria-current={current ? "step" : undefined}>
                <div className="ver-rung-head">
                  <span className="ver-rung-mark" aria-hidden="true">
                    {reached ? <Icon name="check" /> : <span className="ver-rung-dot" />}
                  </span>
                  <h3>
                    {b.label}
                    {current && <span className="pill pill-info ver-you">You are here</span>}
                  </h3>
                </div>
                <p className="ver-rung-text">{b.promise}</p>
                {adds.length > 0 && (
                  <ul className="ver-rung-needs" aria-label={`What ${b.label} adds`}>
                    {adds.map(kind => {
                      const state = checkState(byKind.get(kind));
                      return (
                        <li key={kind} className={`ver-need is-${state}`}>
                          <Icon name={state === "passed" ? "check" : state === "waiting" ? "clock" : state === "failed" ? "alert" : "minus"} />
                          <span>{CHECK_KINDS[kind].label}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="dash-section" aria-labelledby="ver-checks-h">
        <div className="dash-section-head">
          <div>
            <h2 id="ver-checks-h">Your checks</h2>
            <p className="muted">Send each one as a photo or PDF (up to 8 MB) with a short note. A failed check can be sent again.</p>
          </div>
        </div>
        <VerificationChecks businessId={detail.id} checks={checks} security={security} />
      </section>
    </>
  );
}
