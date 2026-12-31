import {
  DEFAULT_CONFIG,
  mergeConfig,
  parseConfigToml,
  type AppConfig,
  type ConfigError,
} from "./config";

export const CONFIG_FILE_NAME = "scanline.toml";
export const CONFIG_POLL_MS = 1000;

/** Reads a config file as UTF-8, or `null` when the file does not exist. */
export type ConfigReader = (path: string) => Promise<string | null>;

export interface ConfigWatcherOptions {
  /** The file to watch, or `null` where the host has no data directory. */
  path: string | null;
  /** Values used for keys omitted from the file. */
  defaults?: Readonly<AppConfig>;
  read: ConfigReader;
  /** A valid, complete configuration changed. */
  onChange: (config: AppConfig) => void;
  /** The current file is invalid; the last valid configuration is kept. */
  onErrors: (errors: ConfigError[]) => void;
  /** Schedules a repeating poll and returns its cancel function. */
  schedule?: (fn: () => void, ms: number) => () => void;
  pollMs?: number;
  /** Apple shortcut conventions (`mod` = Command). */
  appleKeys?: boolean;
}

function defaultSchedule(fn: () => void, ms: number): () => void {
  const id = setInterval(fn, ms);
  return () => clearInterval(id);
}

function messageOf(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause);
  // Keep read errors single-line and free of terminal control sequences.
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").slice(0, 512);
}

/**
 * Polls `scanline.toml`, applies valid edits without restarting the session
 * and keeps the previous configuration when an edit has errors. A missing
 * file falls back to the defaults.
 */
export class ConfigWatcher {
  private current: AppConfig;
  private lastText: string | null | undefined = undefined;
  private lastReadError: string | null = null;
  private stopped = false;
  private busy = false;
  private cancel: (() => void) | null = null;

  constructor(private readonly options: ConfigWatcherOptions) {
    this.current = { ...(options.defaults ?? DEFAULT_CONFIG) };
  }

  /** The last applied configuration. */
  config(): AppConfig {
    return this.current;
  }

  start(): void {
    if (this.stopped) return;
    if (this.options.path === null) {
      this.options.onChange(this.current);
      return;
    }
    void this.refresh();
    const schedule = this.options.schedule ?? defaultSchedule;
    this.cancel = schedule(() => {
      void this.refresh();
    }, this.options.pollMs ?? CONFIG_POLL_MS);
  }

  stop(): void {
    this.stopped = true;
    this.cancel?.();
    this.cancel = null;
  }

  /** Reads the file once now. Exposed for deterministic tests and reloads. */
  async refresh(): Promise<void> {
    const path = this.options.path;
    if (this.stopped || path === null || this.busy) return;
    this.busy = true;
    try {
      const hadReadError = this.lastReadError !== null;
      let text: string | null;
      try {
        text = await this.options.read(path);
      } catch (cause) {
        if (this.stopped) return;
        const message = messageOf(cause);
        if (message !== this.lastReadError) {
          this.lastReadError = message;
          this.options.onErrors([{ line: 0, message: `cannot read ${path}: ${message}` }]);
        }
        return;
      }
      if (this.stopped) return;
      this.lastReadError = null;
      // After a read error, re-emit even unchanged content so the caller
      // clears the stale error through onChange/onErrors.
      if (!hadReadError && text === this.lastText) return;
      this.lastText = text;

      if (text === null) {
        this.current = { ...(this.options.defaults ?? DEFAULT_CONFIG) };
        this.options.onChange(this.current);
        return;
      }

      const parsed = parseConfigToml(text, {
        appleKeys: this.options.appleKeys === true,
      });
      if (parsed.errors.length > 0) {
        this.options.onErrors(parsed.errors);
        return;
      }
      this.current = mergeConfig(this.options.defaults ?? DEFAULT_CONFIG, parsed.overrides);
      this.options.onChange(this.current);
    } finally {
      this.busy = false;
    }
  }
}
