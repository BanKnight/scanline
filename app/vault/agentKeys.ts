/**
 * Local ssh-agent key discovery (feature 26). Rust lists the public
 * identities the agent offers (`label`, `algorithm`, `fingerprint`); the
 * private keys never leave the agent. Tests inject a deterministic source.
 */

import { SshClient } from "scanline-native";

export interface LiveAgentKey {
  label: string;
  algorithm: string;
  fingerprint: string;
}

export interface AgentKeyScan {
  ok: boolean;
  keys: LiveAgentKey[];
  /** Raw error from the transport, localized by the page. */
  error: string;
}

/** Injectable local agent source (tests provide an in-memory fake). */
export interface AgentKeySource {
  scan(): Promise<AgentKeyScan>;
}

export function parseAgentKeys(json: string): LiveAgentKey[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const keys: LiveAgentKey[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const record = item as Record<string, unknown>;
    if (
      typeof record.label !== "string" ||
      typeof record.algorithm !== "string" ||
      typeof record.fingerprint !== "string" ||
      record.label.length === 0 ||
      record.label.length > 160 ||
      record.algorithm.length === 0 ||
      record.algorithm.length > 64 ||
      record.fingerprint.length === 0 ||
      record.fingerprint.length > 128
    ) {
      return null;
    }
    keys.push({
      label: record.label,
      algorithm: record.algorithm,
      fingerprint: record.fingerprint,
    });
  }
  return keys;
}

export const NATIVE_AGENT_KEY_SOURCE: AgentKeySource = {
  scan: async () => {
    try {
      const keys = parseAgentKeys(await new SshClient().listAgentKeys());
      if (keys === null) {
        return { ok: false, keys: [], error: "ssh agent: malformed response" };
      }
      return { ok: true, keys, error: "" };
    } catch (cause) {
      return {
        ok: false,
        keys: [],
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
  },
};
