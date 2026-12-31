// First-connection and changed server host-key trust (feature 26, design
// spec §6.2). The workspace opens a global approval overlay for new or
// changed fingerprints; a match against the local vault's known_hosts
// proceeds without asking. Pure types + helpers, no NSH imports.

export type HostKeyStatus = "new" | "changed";

/** Overlay choices: accept once / remember / update changed fingerprint / reject. */
export type HostKeyDecision = "accept" | "remember" | "update" | "reject";

/** Outcome reported to the caller waiting on the host-key gate. */
export type HostKeyOutcome =
  | "matched"
  | "accepted"
  | "remembered"
  | "updated"
  | "rejected"
  | "refused";

/** Host key reported by the transport after the SSH key exchange. */
export interface HostKeyObservation {
  algorithm: string;
  fingerprint: string;
}

/** Pending host-key trust request rendered by `HostKeyOverlay`. */
export interface HostKeyRequest {
  hostId: string;
  hostName: string;
  address: string;
  port: number;
  algorithm: string;
  fingerprint: string;
  /** Stored fingerprint for a `changed` key; empty for a `new` key. */
  previousFingerprint: string;
  status: HostKeyStatus;
  requestedAt: number;
}
