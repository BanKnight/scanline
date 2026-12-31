import { platform } from "nsh";
import { t } from "nsh/i18n";
import { Pty, SshClient } from "scanline-native";

/**
 * The byte/session side of a terminal session. Desktop builds wrap the native
 * `Pty` class; the web target has no local PTY and reports a clear error;
 * tests can pass a deterministic double (no native module injection needed).
 */
export interface TerminalTransport {
  spawn(
    program: string,
    args: string[],
    env: Record<string, string>,
    cols: number,
    rows: number,
  ): number;
  /**
   * Starts an already-connected remote shell sized `cols` x `rows`; returns
   * the reported pid (0 for remote sessions). Present only on transports
   * backed by a connected SSH client, which replaces `spawn` in
   * `TerminalSession.start`.
   */
  startRemote?(cols: number, rows: number): Promise<number>;
  nextOutput(): Promise<Uint8Array>;
  waitExit(): Promise<number | null>;
  write(data: Uint8Array): void;
  resize(cols: number, rows: number): void;
  close(): void;
  invalidateForegroundCache(): void;
  shellInForeground(fresh: boolean): boolean;
}

/** Native PTY transport backed by the `Pty` class in `scanline-native`. */
export class PtyTransport implements TerminalTransport {
  private readonly pty = new Pty();

  spawn(
    program: string,
    args: string[],
    env: Record<string, string>,
    cols: number,
    rows: number,
  ): number {
    return this.pty.spawn(program, args, env, cols, rows);
  }

  nextOutput(): Promise<Uint8Array> {
    return this.pty.nextOutput();
  }

  waitExit(): Promise<number | null> {
    return this.pty.waitExit();
  }

  write(data: Uint8Array): void {
    this.pty.write(data);
  }

  resize(cols: number, rows: number): void {
    this.pty.resize(cols, rows);
  }

  close(): void {
    this.pty.close();
  }

  invalidateForegroundCache(): void {
    this.pty.invalidateForegroundCache();
  }

  shellInForeground(fresh: boolean): boolean {
    return this.pty.shellInForeground(fresh);
  }
}

/**
 * Transport for a connected SSH client (feature 26). The workspace performs
 * key exchange, host-key approval and authentication through the same
 * `SshClient`, then hands it to a new terminal session; `startRemote` opens
 * the shell channel once the pane knows its size.
 */
export class SshTransport implements TerminalTransport {
  constructor(
    private readonly client: SshClient,
    private readonly term = "xterm-256color",
  ) {}

  spawn(
    _program: string,
    _args: string[],
    _env: Record<string, string>,
    _cols: number,
    _rows: number,
  ): number {
    throw new Error(t("terminal.remoteOnly"));
  }

  async startRemote(cols: number, rows: number): Promise<number> {
    await this.client.openShell(cols, rows, this.term);
    return 0;
  }

  nextOutput(): Promise<Uint8Array> {
    return this.client.nextOutput();
  }

  waitExit(): Promise<number | null> {
    return this.client.waitExit();
  }

  write(data: Uint8Array): void {
    this.client.write(data);
  }

  resize(cols: number, rows: number): void {
    this.client.resize(cols, rows);
  }

  close(): void {
    this.client.close();
  }

  invalidateForegroundCache(): void {}

  shellInForeground(_fresh: boolean): boolean {
    return false;
  }
}

/**
 * Web transport placeholder: browsers have no local PTY. Spawning fails with
 * the localized message shown in the status strip; remote sessions will
 * arrive over WebSocket/SSH (M4 feature 22/26) instead of this class.
 */
export class WebTerminalTransport implements TerminalTransport {
  spawn(
    _program: string,
    _args: string[],
    _env: Record<string, string>,
    _cols: number,
    _rows: number,
  ): number {
    throw new Error(t("terminal.webUnavailable"));
  }

  async nextOutput(): Promise<Uint8Array> {
    return new Uint8Array(0);
  }

  async waitExit(): Promise<number | null> {
    return null;
  }

  write(_data: Uint8Array): void {
    throw new Error(t("terminal.webUnavailable"));
  }

  resize(_cols: number, _rows: number): void {}

  close(): void {}

  invalidateForegroundCache(): void {}

  shellInForeground(_fresh: boolean): boolean {
    return false;
  }
}

/** Picks the transport for a target OS (`web` gets the placeholder). */
export function terminalTransportFor(os: string): TerminalTransport {
  return os === "web" ? new WebTerminalTransport() : new PtyTransport();
}

/** Picks the transport for the running target: native PTY or web placeholder. */
export function createTerminalTransport(): TerminalTransport {
  return terminalTransportFor(platform.os);
}
