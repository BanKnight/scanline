import { cleanup, mount, signal, Text, token, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Window } from "nsh/desktop";
import { Pty } from "scanline-native";

import { Button } from "../ui/Button";

// Mirrors TerminalScreen's PTY wiring (TextDecoder + Terminal.write) to
// measure the TSX pipeline inside the real QuickJS engine. Native PTY timing
// lives in ext/scanline-native/src/pty.rs `latency_benchmark`.
const result = signal("idle");
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

let terminal: TerminalRef | null = null;

async function waitChunk(pty: Pty, needle: string, acc: string): Promise<string> {
  while (!acc.includes(needle)) {
    const chunk = await pty.nextOutput();
    if (chunk.length === 0) throw new Error("PTY closed");
    acc += decoder.decode(chunk, { stream: true });
  }
  return acc;
}

async function runBenchmark() {
  if (terminal === null) return;
  result.set("running");
  const pty = new Pty();
  const ref = terminal;
  try {
    pty.spawn("/bin/sh", [], { TERM: "xterm-256color" }, 80, 24);
    let pending = "";
    pty.write(encoder.encode("PS1=''; PROMPT_COMMAND=; printf 'LAT\\137READY\\n'\n"));
    pending = await waitChunk(pty, "LAT_READY", pending);

    // Keystroke echo: line discipline returns each byte immediately.
    const echoRounds = 1000;
    pending = "";
    const echoStart = Date.now();
    for (let i = 0; i < echoRounds; i += 1) {
      const ch = String.fromCharCode(97 + (i % 26));
      pty.write(encoder.encode(ch));
      while (!pending.includes(ch)) {
        const chunk = await pty.nextOutput();
        if (chunk.length === 0) throw new Error("PTY closed");
        const text = decoder.decode(chunk, { stream: true });
        pending += text;
        ref.write(text);
      }
      pending = pending.slice(pending.indexOf(ch) + 1);
    }
    const echoMs = (Date.now() - echoStart) / echoRounds;

    pty.write(encoder.encode("\x03"));
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    const cancel = pty.drain();
    if (cancel.length > 0) ref.write(decoder.decode(cancel, { stream: true }));
    pty.write(encoder.encode("stty -echo\n"));
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    const setup = pty.drain();
    if (setup.length > 0) ref.write(decoder.decode(setup, { stream: true }));

    // Shell builtin roundtrip with echo off; markers come from printf only.
    const commandRounds = 200;
    pending = "";
    const commandStart = Date.now();
    for (let i = 0; i < commandRounds; i += 1) {
      const marker = `LAT_CMD_${i}_OK`;
      pty.write(encoder.encode(`printf 'LAT\\137CMD_%d_OK\\n' ${i}\n`));
      while (!pending.includes(marker)) {
        const chunk = await pty.nextOutput();
        if (chunk.length === 0) throw new Error("PTY closed");
        const text = decoder.decode(chunk, { stream: true });
        pending += text;
        ref.write(text);
      }
      pending = pending.slice(pending.indexOf(marker) + marker.length);
    }
    const commandMs = (Date.now() - commandStart) / commandRounds;
    result.set(
      `echo=${echoMs.toFixed(3)}ms command=${commandMs.toFixed(3)}ms`,
    );
  } catch (cause) {
    result.set(`error=${cause instanceof Error ? cause.message : String(cause)}`);
  } finally {
    pty.close();
  }
}

function LatencyFixture() {
  cleanup(() => {
    terminal = null;
  });

  return (
    <Window
      id="main"
      title="Latency"
      defaultSize={{ width: 800, height: 500 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-col bg-base">
        <View class="flex-1 min-h-0">
          <Terminal
            class="flex-1"
            testID="latency-terminal"
            readOnly
            ref={(instance) => {
              terminal = instance;
            }}
            fontSize={token("term-font-size")}
            lineHeight={token("term-line-height")}
          />
        </View>
        <Button
          label="run benchmark"
          testID="run"
          size="sm"
          onPress={() => {
            void runBenchmark();
          }}
        />
        <Text testID="result">{result()}</Text>
      </View>
    </Window>
  );
}

mount(() => <LatencyFixture />);
