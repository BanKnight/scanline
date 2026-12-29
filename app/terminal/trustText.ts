// Localized display helpers for the trust infrastructure (approval impact
// preview, rule hit times, block detail relative times). Kept free of NSH
// imports so pure tests can cover the wording decisions.

import type { TranslationKey } from "nsh/i18n";

import type { ImpactCode, ImpactFact, TrustOrigin, TrustScope } from "./trust";

const IMPACT_KEY: Record<ImpactCode, TranslationKey> = {
  "force-push": "approval.impact.force-push",
  "force-push-lease": "approval.impact.force-push-lease",
  "recursive-delete": "approval.impact.recursive-delete",
  "reset-hard": "approval.impact.reset-hard",
  privilege: "approval.impact.privilege",
  "chmod-recursive": "approval.impact.chmod-recursive",
  "raw-disk": "approval.impact.raw-disk",
  format: "approval.impact.format",
  "overwrite-file": "approval.impact.overwrite-file",
  "pipe-shell": "approval.impact.pipe-shell",
  "force-kill": "approval.impact.force-kill",
  generic: "approval.impactGeneric",
};

/** Localized impact sentence for one analyzed command fact. */
export function impactText(
  fact: ImpactFact,
  translate: (key: TranslationKey) => string,
): string {
  return translate(IMPACT_KEY[fact.code]);
}

/** Localized impact preview joined into one paragraph. */
export function impactPreview(
  facts: readonly ImpactFact[],
  irreversible: boolean,
  translate: (key: TranslationKey) => string,
): string {
  const parts = facts.map((fact) => impactText(fact, translate));
  const body = parts.length > 0 ? parts.join(" ") : translate("approval.impactGeneric");
  return irreversible
    ? `${body} ${translate("approval.irreversible")}`
    : body;
}

export function scopeKey(scope: TrustScope): TranslationKey {
  return scope === "global" ? "rules.scopeGlobal" : "rules.scopeTerminal";
}

export function originKey(origin: TrustOrigin): TranslationKey {
  return origin === "approval" ? "rules.originApproval" : "rules.originManual";
}

/** Relative age label for a block's start time (`2 分前`, `Just now`, ...). */
export function relativeAge(
  at: number,
  now: number,
  translate: (
    key: TranslationKey,
    params?: Record<string, string | number>,
  ) => string,
): string {
  const diff = Math.max(0, now - at);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return translate("blockDetail.justNow");
  if (minutes < 60) return translate("blockDetail.minutesAgo", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return translate("blockDetail.hoursAgo", { count: hours });
  return translate("blockDetail.daysAgo", { count: Math.floor(hours / 24) });
}
