// SSH connection seam for the host library (feature 26). The workspace owns
// the trust decisions (host-key approval, credential prompts, audit); a
// `HostConnector` is the transport side: key exchange, host-key decision,
// authentication and handing the connected client to a terminal session.
// Native builds use `NativeHostConnector` (Rust `SshClient` over russh); tests
// inject a deterministic fake.

import { platform } from "nsh";
import { SshClient } from "scanline-native";

import { SshTransport, type TerminalTransport } from "./transport";

/** Server host key observed during key exchange (before trust is decided). */
export interface HostKeyInfo {
  algorithm: string;
  fingerprint: string;
}

/** Result of starting one forwarding rule (`startForward` JSON). */
export interface ForwardStartInfo {
  id: string;
  /** Actual listen address, e.g. `127.0.0.1:8080` (port may be ephemeral). */
  bind: string;
  port: number;
}

/** Byte counters of one active forwarding rule. */
export interface ForwardStatsEntry {
  id: string;
  up: number;
  down: number;
}

export interface HostConnector {
  /**
   * Opens the connection and resolves once the server presented its host key;
   * the handshake stays paused until `decideHostKey`.
   */
  connect(address: string, port: number): Promise<HostKeyInfo>;
  /** Accepts (completes the handshake) or rejects (closes) the host key. */
  decideHostKey(accept: boolean): Promise<boolean>;
  authenticateKey(username: string, secret: string): Promise<void>;
  authenticatePassword(username: string, password: string): Promise<void>;
  /** Signs in with whichever identity the local ssh-agent offers. */
  authenticateAgent(username: string): Promise<void>;
  /** Transport for the shell channel, sharing this connection's client. */
  transport(): TerminalTransport;
  /** Starts one port-forwarding rule (feature 26; authenticated SSH only). */
  startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string>;
  /** Stops one forwarding rule by id; resolves once removed. */
  stopForward(id: string): Promise<void>;
  /** Active rules and byte counters as JSON (`ForwardStatsEntry[]`). */
  forwardStats(): string;
  /** Closes the connection when no session took it over. */
  close(): void;
}

/** One connection attempt; `null` when SSH is unavailable. */
export type HostConnectorFactory = () => HostConnector | null;

/** Credential the global overlay asks for right before connecting. */
export type HostCredentialKind = "password" | "passphrase";

export interface HostCredentialRequest {
  hostId: string;
  hostName: string;
  username: string;
  address: string;
  port: number;
  kind: HostCredentialKind;
  /** Localized error from a previous attempt (e.g. wrong passphrase). */
  error: string;
}

function parseHostKey(json: string): HostKeyInfo {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("host key response is malformed");
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("host key response is malformed");
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record.algorithm !== "string" ||
    typeof record.fingerprint !== "string" ||
    record.algorithm.length === 0 ||
    record.fingerprint.length === 0
  ) {
    throw new Error("host key response is malformed");
  }
  return {
    algorithm: record.algorithm,
    fingerprint: record.fingerprint,
  };
}

class NativeHostConnector implements HostConnector {
  private readonly client = new SshClient();
  private handedOver = false;

  async connect(address: string, port: number): Promise<HostKeyInfo> {
    return parseHostKey(await this.client.connect(address, port));
  }

  decideHostKey(accept: boolean): Promise<boolean> {
    return this.client.decideHostKey(accept);
  }

  authenticateKey(username: string, secret: string): Promise<void> {
    return this.client.authenticateKey(username, secret);
  }

  authenticatePassword(username: string, password: string): Promise<void> {
    return this.client.authenticatePassword(username, password);
  }

  authenticateAgent(username: string): Promise<void> {
    return this.client.authenticateAgent(username);
  }

  transport(): TerminalTransport {
    this.handedOver = true;
    return new SshTransport(this.client);
  }

  startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string> {
    return this.client.startForward(
      id,
      kind,
      bindHost,
      bindPort,
      targetHost,
      targetPort,
    );
  }

  stopForward(id: string): Promise<void> {
    return this.client.stopForward(id);
  }

  forwardStats(): string {
    return this.client.forwardStats();
  }

  close(): void {
    if (!this.handedOver) this.client.close();
  }
}

/** Parses the `startForward` JSON reply; throws on malformed input. */
export function parseForwardStart(json: string): ForwardStartInfo {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("forward response is malformed");
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("forward response is malformed");
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    record.id.length === 0 ||
    typeof record.bind !== "string" ||
    typeof record.port !== "number" ||
    !Number.isInteger(record.port)
  ) {
    throw new Error("forward response is malformed");
  }
  return { id: record.id, bind: record.bind, port: record.port };
}

/** Parses `forwardStats()` JSON defensively; invalid entries are dropped. */
export function parseForwardStats(json: string): ForwardStatsEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const entries: ForwardStatsEntry[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.id !== "string" ||
      typeof record.up !== "number" ||
      typeof record.down !== "number" ||
      !Number.isFinite(record.up) ||
      !Number.isFinite(record.down)
    ) {
      continue;
    }
    entries.push({
      id: record.id,
      up: Math.max(0, record.up),
      down: Math.max(0, record.down),
    });
  }
  return entries;
}

/** Native SSH connections exist on every target except the browser shell. */
export function canConnectNative(): boolean {
  return platform.os !== "web";
}

/** Native SSH connector factory. */
export function createNativeHostConnector(): HostConnector {
  return new NativeHostConnector();
}
