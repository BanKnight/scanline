import {
  cleanup,
  Clipboard,
  computed,
  effect,
  platform,
  signal,
  token,
  View,
  type Accessor,
} from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { t } from "nsh/i18n";
import { Pty } from "scanline-native";

import type { AppConfig, CrtTheme } from "../settings/config";
import { appConfig, startSettings } from "../settings/runtime";
import { StatusBar, type SessionStatus } from "../ui/StatusBar";
import { Surface } from "../ui/Surface";
import { TitleBar } from "../ui/TitleBar";
import { encodePaste, PasteModeTracker } from "./paste";

interface Shell {
  program: string;
  args: string[];
}

function defaultShell(): Shell {
  // Shell selection from user configuration (TOML) arrives with M1 P0;
  // until then use fixed platform defaults rather than trusting env paths.
  if (platform.os === "windows") {
    return { program: "powershell.exe", args: ["-NoLogo"] };
  }
  if (platform.os === "macos") {
    return { program: "/bin/zsh", args: ["-l"] };
  }
  return { program: "/bin/bash", args: ["-l"] };
}

const TITLE_MAX_CODE_POINTS = 256;

/** C0/C1 controls, bidi overrides/isolates, zero-width marks and BOM. */
function isUnsafeTitleChar(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

const ANSI_TOKENS = [
  "ansi-0",
  "ansi-1",
  "ansi-2",
  "ansi-3",
  "ansi-4",
  "ansi-5",
  "ansi-6",
  "ansi-7",
  "ansi-8",
  "ansi-9",
  "ansi-10",
  "ansi-11",
  "ansi-12",
  "ansi-13",
  "ansi-14",
  "ansi-15",
] as const;

export interface TerminalScreenProps {
  /** Injects settings (tests/previews); defaults to the live `scanline.toml`. */
  config?: Accessor<AppConfig>;
}

/** The terminal shell: caption bar, live PTY-backed terminal, status strip. */
export function TerminalScreen(props: TerminalScreenProps = {}) {
  const pty = new Pty();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const pasteMode = new PasteModeTracker();

  const config = props.config ?? appConfig;
  const fontSize = computed(() => config().fontSize ?? token("term-font-size"));
  const lineHeight = computed(() => {
    const configured = config().lineHeight ?? token("term-line-height");
    // Never let a row be shorter than its glyphs if only font_size is set.
    return Math.max(configured, fontSize());
  });
  // NSH Terminal reads `scrollback` once when creating its emulator
  // (`props.scrollback.get_untracked()`), so an edit applies to the next
  // mount; live config edits keep the current session and its capacity.
  const scrollback = computed(() => config().scrollback ?? token("scrollback-default"));
  const fontFamily = computed(() => config().fontFamily ?? token("font-mono"));
  const theme = computed<CrtTheme>(() => config().theme);
  const palette = computed(() => ({
    foreground: token("term-ink"),
    background: token("term"),
    ansi: ANSI_TOKENS.map((name) => token(name)),
  }));

  const status = signal<SessionStatus>("starting");
  const pid = signal(0);
  const cols = signal(80);
  const rows = signal(24);
  const title = signal("");
  const exitCode = signal<number | null>(null);
  const error = signal("");

  let terminal: TerminalRef | null = null;
  let started = false;
  let stopped = false;
  let focusPending = true;

  effect(() => {
    if (props.config !== undefined) return;
    return startSettings();
  });

  cleanup(() => {
    stopped = true;
    terminal = null;
    pty.close();
  });

  const fail = (cause: unknown) => {
    if (stopped) return;
    stopped = true;
    terminal = null;
    pty.close();
    status.set("failed");
    exitCode.set(null);
    error.set(cause instanceof Error ? cause.message : String(cause));
  };

  const pumpOutput = async () => {
    while (!stopped) {
      const chunk = await pty.nextOutput();
      if (stopped || chunk.length === 0) break;
      if (terminal === null) continue;
      const text = decoder.decode(chunk, { stream: true });
      if (text.length > 0) {
        pasteMode.feed(text);
        terminal.write(text);
      }
    }
    if (!stopped && terminal !== null) {
      const tail = decoder.decode();
      if (tail.length > 0) terminal.write(tail);
    }
  };

  const watchExit = async () => {
    const code = await pty.waitExit();
    if (stopped) return;
    status.set("exited");
    exitCode.set(code);
  };

  const start = (ref: TerminalRef) => {
    terminal = ref;
    if (started) return;
    started = true;
    ref.focus();

    const shell = defaultShell();
    try {
      const childPid = pty.spawn(
        shell.program,
        shell.args,
        { TERM: "xterm-256color", COLORTERM: "truecolor" },
        cols(),
        rows(),
      );
      pid.set(childPid);
      status.set("running");
    } catch (cause) {
      fail(cause);
      return;
    }
    pumpOutput().catch((cause) => {
      if (!stopped) fail(cause);
    });
    watchExit().catch((cause) => {
      if (!stopped) fail(cause);
    });
  };

  const send = (data: string) => {
    if (stopped) return;
    try {
      pty.write(encoder.encode(data));
    } catch {
      // Input before spawn or after close is dropped; a full bounded input
      // queue drops that chunk too. The exit/error watchers own the status.
    }
  };

  const copySelection = (event: { text: string; dragging: boolean }) => {
    // Select-to-copy: once the pointer releases a non-empty selection, put it
    // on the clipboard. Clipboard.writeText refuses cleanly without capability.
    if (stopped || event.dragging || event.text.length === 0) return;
    void Clipboard.writeText(event.text).catch(() => {});
  };

  const pasteFromClipboard = async () => {
    if (stopped) return;
    try {
      const text = await Clipboard.readText();
      if (stopped || text.length === 0) return;
      send(encodePaste(text, pasteMode.active));
    } catch {
      // Empty or unavailable clipboard: right-click paste does nothing.
    }
  };

  const resize = (nextCols: number, nextRows: number) => {
    const clamp = (value: number, fallback: number) =>
      Number.isFinite(value)
        ? Math.max(1, Math.min(65535, Math.trunc(value)))
        : fallback;
    const width = clamp(nextCols, cols());
    const height = clamp(nextRows, rows());
    cols.set(width);
    rows.set(height);
    try {
      pty.resize(width, height);
    } catch {
      // The initial size is applied by spawn; a resize before spawn is kept
      // in the signals and picked up there.
    }
  };

  const updateTitle = (value: string) => {
    // Drop controls, bidi overrides/isolates and zero-width marks; stop
    // scanning once 256 kept code points are collected (keeps surrogates).
    let clean = "";
    let count = 0;
    for (const ch of value) {
      if (count >= TITLE_MAX_CODE_POINTS) break;
      if (!isUnsafeTitleChar(ch)) {
        clean += ch;
        count += 1;
      }
    }
    title.set(clean);
  };

  return (
    <View class="flex-1 flex-col bg-base text-ink-1">
      <TitleBar title="Scanline" subtitle={title()} />
      <Surface variant="terminal" testID="terminal-surface" class="flex-1 min-h-0 px-3 py-2">
        <View class="flex-1 flex-col" selectable onSelectionChange={copySelection}>
          <Terminal
            class="flex-1"
            testID="terminal"
            accessibilityLabel={t("terminal.label")}
            fontFamily={fontFamily()}
            scrollback={scrollback()}
            fontSize={fontSize()}
            lineHeight={lineHeight()}
            cursorBlink
            cursorClass="bg-brand"
            palette={palette()}
            ref={start}
            onLayout={() => {
              // `focus()` is only honored once the input is mounted and laid
              // out; the ref callback runs earlier on some hosts.
              if (focusPending && terminal !== null) {
                focusPending = false;
                terminal.focus();
              }
            }}
            onData={(event) => send(event.data)}
            onResize={(event) => resize(event.cols, event.rows)}
            onTitleChange={(event) => updateTitle(event.title)}
            onContextMenu={() => {
              terminal?.focus();
              void pasteFromClipboard();
            }}
          />
        </View>
      </Surface>
      <StatusBar
        status={status()}
        pid={pid()}
        cols={cols()}
        rows={rows()}
        exitCode={exitCode()}
        error={error()}
        theme={theme()}
      />
    </View>
  );
}
