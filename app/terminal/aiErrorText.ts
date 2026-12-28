import { t } from "nsh/i18n";

import { AiError } from "../ai/client";

export interface AiErrorDetails {
  code: string;
  status: number;
}

/** Normalizes a thrown client/runtime error without exposing raw messages. */
export function aiErrorDetails(cause: unknown): AiErrorDetails {
  if (cause instanceof AiError) return { code: cause.code, status: cause.status };
  if (typeof cause === "object" && cause !== null) {
    const code = (cause as { code?: unknown }).code;
    const status = (cause as { status?: unknown }).status;
    return {
      code:
        typeof code === "string" && code.length > 0 && code.length <= 40
          ? code
          : "network",
      status: typeof status === "number" ? status : 0,
    };
  }
  return { code: "network", status: 0 };
}

/** Localized message for an AI client/operation error code; no raw server text. */
export function aiErrorMessage(code: string, status = 0): string {
  switch (code) {
    case "unconfigured":
      return t("ai.error.unconfigured");
    case "missing-model":
      return t("ai.error.missingModel");
    case "missing-key":
      return t("ai.error.missingKey");
    case "invalid-key-env":
      return t("ai.error.invalidKeyEnv");
    case "invalid-endpoint":
      return t("ai.error.invalidEndpoint");
    case "access-denied":
      return t("ai.error.accessDenied");
    case "http":
      return t("ai.error.http", { status });
    case "timeout":
      return t("ai.error.timeout");
    case "aborted":
      return t("ai.error.aborted");
    case "invalid-response":
      return t("ai.error.invalidResponse");
    case "fix-invalid":
    case "ai-invalid":
      return t("ai.error.fixInvalid");
    case "fix-unavailable":
      return t("ai.error.fixUnavailable");
    case "insert-invalid":
      return t("palette.insertInvalid");
    case "insert-failed":
      return t("palette.insertFailed");
    default:
      return t("ai.error.network");
  }
}
