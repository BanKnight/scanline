import { t, type TranslationKey } from "nsh/i18n";

import type { VaultErrorCode } from "../vault/model";

/** Localized message for every vault operation error code. */
export function hostErrorKey(error: VaultErrorCode): TranslationKey {
  switch (error) {
    case "passphrase":
      return "hosts.errorPassphrase";
    case "name":
      return "hosts.errorName";
    case "address":
      return "hosts.errorAddress";
    case "port":
      return "hosts.errorPort";
    case "group":
      return "hosts.errorGroup";
    case "username":
      return "hosts.errorUsername";
    case "services":
      return "hosts.errorServices";
    case "keyMissing":
      return "hosts.errorKeyMissing";
    case "nameTaken":
      return "hosts.errorNameTaken";
    case "referenced":
      return "hosts.errorReferenced";
    case "storage":
      return "hosts.errorStorage";
    case "notFound":
      return "hosts.errorNotFound";
    case "tunnelName":
      return "tunnel.validateName";
    case "tunnelKind":
      return "tunnel.validateKind";
    case "bindHost":
      return "tunnel.validateBindHost";
    case "bindPort":
      return "tunnel.validateBindPort";
    case "targetHost":
      return "tunnel.validateTargetHost";
    case "targetPort":
      return "tunnel.validateTargetPort";
    case "tunnelConflict":
      return "tunnel.ruleConflict";
    case "invalid":
    default:
      return "hosts.errorInvalid";
  }
}

/** Localized message for a tunnel rule draft/save error. */
export function ruleErrorMessage(error: VaultErrorCode): string {
  if (error === "storage") {
    return t("tunnel.ruleDraftSaveFailed", { error: t(hostErrorKey(error)) });
  }
  return t(hostErrorKey(error));
}
