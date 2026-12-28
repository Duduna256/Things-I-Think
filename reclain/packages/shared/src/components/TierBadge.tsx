// The badge customers see for a business's verification tier. Server-safe (no hooks), so it
// works in cards, venue pages and admin tables alike. Says only what the checks behind the
// tier back up (see lib/verification/rules.ts). Styles: "Tier badges" at the end of globals.css.

import { badgeFor } from "../lib/verification/rules";
import type { BusinessTier } from "../lib/types";
import { Icon } from "./Icon";

export function TierBadge({ tier, size = "sm", className }: { tier: BusinessTier; size?: "sm" | "md"; className?: string }) {
  // A card says nothing about a business that's only signed up; a page says so quietly.
  if (tier === "registered" && size === "sm") return null;
  const badge = badgeFor(tier);
  const classes = `tier tier-${tier} tier-${size}${className ? ` ${className}` : ""}`;
  if (tier === "registered") {
    return (
      <span className={classes}>
        {badge.meaning}
        <span className="sr-only">. {badge.promise}</span>
      </span>
    );
  }
  return (
    <span className={classes}>
      <Icon name="shield" />
      {badge.label}
      <span className="sr-only">: {badge.meaning}</span>
    </span>
  );
}
