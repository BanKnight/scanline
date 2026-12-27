import { cleanup, signal, token, platform, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { t } from "nsh/i18n";
import { Pty } from "scanline-native";

import { StatusBar, type SessionStatus } from "../ui/StatusBar";
import { Surface } from "../ui/Surface";
import { TitleBar } from "../ui/TitleBar";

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

function ansiPalette(): string[] {
  return ANSI_TOKENS.map((name) => token(name));
}

/** The terminal shell: caption bar, live PTY-backed terminal, status strip. */
export function TerminalScreen() {
  const pty = new Pty();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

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
      if (text.length > 0) terminal.write(text);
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
    // Control characters and long OSC titles must not reach the UI unbounded.
    const clean = value.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 256);
    title.set(clean);
  };

  return (
    <View class="flex-1 flex-col bg-base text-ink-1">
      <TitleBar title="Scanline" subtitle={title()} />
      <Surface variant="terminal" class="flex-1 min-h-0 px-3 py-2">
        <Terminal
          class="flex-1"
          accessibilityLabel={t("terminal.label")}
          scrollback={token("scrollback-default")}
          fontSize={token("term-font-size")}
          lineHeight={token("term-line-height")}
          cursorBlink
          cursorClass="bg-brand"
          palette={{
            foreground: token("term-ink"),
            background: token("term"),
            ansi: ansiPalette(),
          }}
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
        />
      </Surface>
      <StatusBar
        status={status()}
        pid={pid()}
        cols={cols()}
        rows={rows()}
        exitCode={exitCode()}
        error={error()}
      />
    </View>
  );
}
