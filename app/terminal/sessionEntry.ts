// Shared session-row presentation helpers used by the mobile sessions drawer
// and the command palette's tab search.

import { t } from "nsh/i18n";

import type { IconName } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type { SessionEntry, SessionType } from "./workspace";

export const SESSION_ICON: Record<SessionType, IconName> = {
  terminal: "terminal",
  sftp: "folder",
  tunnel: "tunnel",
  rdp: "monitor",
};

/** Localized session-type caption for one session kind. */
export function sessionTypeLabel(type: SessionType): string {
  if (type === "sftp") return t("session.typeSftp");
  if (type === "tunnel") return t("session.typeTunnel");
  if (type === "rdp") return t("session.typeRdp");
  return t("terminal.label");
}

/**
 * Display title for a session row: sanitized shell/tunnel/connection title,
 * falling back to the localized default name for its type.
 */
export function sessionEntryLabel(entry: SessionEntry): string {
  if (entry.type === "tunnel") {
    const title = sanitizeInlineText(entry.title).trim();
    return title.length > 0 ? title : t("tunnel.title");
  }
  if (entry.type === "sftp") {
    const title = sanitizeInlineText(entry.title).trim();
    return title.length > 0 ? title : t("session.typeSftp");
  }
  if (entry.type === "rdp") return t("session.typeRdp");
  const title = sanitizeInlineText(entry.title).trim();
  return title.length > 0 ? title : t("terminal.label");
}
