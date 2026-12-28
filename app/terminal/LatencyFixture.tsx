import { cleanup, mount, signal, Text, token, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Window } from "nsh/desktop";
import { Pty } from "scanline-native";

import { Button } from "../ui/Button";
import { OutputPipeline } from "./pump";

// Mirrors TerminalScreen's PTY wiring through the shared OutputPipeline
// (UTF-8 decode + bracketed paste tracking + OSC 133 block capture +
// Terminal.write) to measure the TSX pipeline inside the real QuickJS engine.
// Native PTY timing lives in ext/scanline-native/src/pty.rs `latency_benchmark`.
const result = signal("idle");
const encoder = new TextEncoder();

let terminal: TerminalRef | null = null;

interface Stats {
  p50: number;
  p99: number;
}

function stats(samples: number[]): Stats {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)))];
  return { p50: at(0.5), p99: at(0.99) };
}

async function waitChunk(
  pty: Pty,
  pipeline: OutputPipeline,
  ref: TerminalRef,
  needle: string,
): Promise<void> {
  let tail = "";
  while (true) {
    const chunk = await pty.nextOutput();
    if (chunk.length === 0) throw new Error("PTY closed");
    const text = pipeline.push(chunk);
    if (text.length > 0) ref.write(text);
    const search = tail + text;
    if (search.includes(needle)) return;
    // Keep only enough of the tail for a marker split across chunks.
    tail = search.slice(-(needle.length - 1));
  }
}

async function runBenchmark() {
  if (terminal === null) return;
  result.set("running");
  const pty = new Pty();
  const ref = terminal;
  const pipeline = new OutputPipeline();
  try {
    pty.spawn("/bin/sh", [], { TERM: "xterm-256color" }, 80, 24);
    let pending = "";
    pty.write(encoder.encode("PS1=''; PROMPT_COMMAND=; printf 'LAT\\137READY\\n'\n"));
    await waitChunk(pty, pipeline, ref, "LAT_READY");

    // Keystroke echo: line discipline returns each byte immediately. Each
    // sample includes the pipeline (decode + trackers + block store) + write.
    const echoRounds = 1000;
    const echoWarmup = 100;
    pending = "";
    const echoSamples: number[] = [];
    for (let i = 0; i < echoRounds + echoWarmup; i += 1) {
      const ch = String.fromCharCode(97 + (i % 26));
      const start = performance.now();
      pty.write(encoder.encode(ch));
      while (!pending.includes(ch)) {
        const chunk = await pty.nextOutput();
        if (chunk.length === 0) throw new Error("PTY closed");
        const text = pipeline.push(chunk);
        pending += text;
        if (text.length > 0) ref.write(text);
      }
      pending = pending.slice(pending.indexOf(ch) + 1);
      if (i >= echoWarmup) echoSamples.push(performance.now() - start);
    }

    pty.write(encoder.encode("\x03"));
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    const cancel = pty.drain();
    if (cancel.length > 0) {
      const text = pipeline.push(cancel);
      if (text.length > 0) ref.write(text);
    }
    pty.write(encoder.encode("stty -echo\n"));
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    const setup = pty.drain();
    if (setup.length > 0) {
      const text = pipeline.push(setup);
      if (text.length > 0) ref.write(text);
    }

    // Shell builtin roundtrip with echo off; markers come from printf only.
    const commandRounds = 200;
    const commandWarmup = 20;
    pending = "";
    const commandSamples: number[] = [];
    for (let i = 0; i < commandRounds + commandWarmup; i += 1) {
      const marker = `LAT_CMD_${i}_OK`;
      const start = performance.now();
      pty.write(encoder.encode(`printf 'LAT\\137CMD_%d_OK\\n' ${i}\n`));
      while (!pending.includes(marker)) {
        const chunk = await pty.nextOutput();
        if (chunk.length === 0) throw new Error("PTY closed");
        const text = pipeline.push(chunk);
        pending += text;
        if (text.length > 0) ref.write(text);
      }
      pending = pending.slice(pending.indexOf(marker) + marker.length);
      if (i >= commandWarmup) commandSamples.push(performance.now() - start);
    }

    // Large plain-output chunk through the same pipeline (no PTY wait):
    // catches a per-character scanner creeping back into the hot path.
    const line = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/ ";
    const chunkText = `${line}\n`.repeat(Math.ceil(4096 / (line.length + 1))).slice(0, 4096);
    const chunkBytes = encoder.encode(chunkText);
    const chunkRounds = 60;
    const chunkWarmup = 5;
    const chunkSamples: number[] = [];
    for (let i = 0; i < chunkRounds + chunkWarmup; i += 1) {
      const start = performance.now();
      const text = pipeline.push(chunkBytes);
      if (text.length > 0) ref.write(text);
      if (i >= chunkWarmup) chunkSamples.push(performance.now() - start);
    }

    // Production read chunks are 64 KiB; measure that size too so a linear
    // extrapolation is not needed to judge the frame budget.
    const bigChunkText = `${line}\n`
      .repeat(Math.ceil(65536 / (line.length + 1)))
      .slice(0, 65536);
    const bigChunkBytes = encoder.encode(bigChunkText);
    const bigChunkRounds = 40;
    const bigChunkWarmup = 4;
    const bigChunkSamples: number[] = [];
    for (let i = 0; i < bigChunkRounds + bigChunkWarmup; i += 1) {
      const start = performance.now();
      const text = pipeline.push(bigChunkBytes);
      if (text.length > 0) ref.write(text);
      if (i >= bigChunkWarmup) bigChunkSamples.push(performance.now() - start);
    }

    // Active command block with ANSI-colored output: exercises OSC 133
    // parsing, escape-sequence stripping, chunked block capture, block
    // normalization and capture-limit truncation, not just plain text.
    const ESC = "\x1b";
    const BEL = "\x07";
    const coloredUnit = `${ESC}[32m${line}${ESC}[0m\n`;
    const coloredText = coloredUnit.repeat(
      Math.max(1, Math.floor(4096 / coloredUnit.length)),
    );
    const coloredBytes = encoder.encode(coloredText);
    const blockStart = encoder.encode(
      `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}echo bench${ESC}]133;C${BEL}`,
    );
    const blockEnd = encoder.encode(`${ESC}]133;D;0${BEL}`);
    const blockRounds = 60;
    const blockWarmup = 5;
    const blockSamples: number[] = [];
    for (let i = 0; i < blockRounds + blockWarmup; i += 1) {
      const start = performance.now();
      const startText = pipeline.push(blockStart);
      const text = pipeline.push(coloredBytes);
      const endText = pipeline.push(blockEnd);
      if (startText.length > 0) ref.write(startText);
      if (text.length > 0) ref.write(text);
      if (endText.length > 0) ref.write(endText);
      if (i >= blockWarmup) blockSamples.push(performance.now() - start);
    }

    const echo = stats(echoSamples);
    const command = stats(commandSamples);
    const chunk = stats(chunkSamples);
    const bigChunk = stats(bigChunkSamples);
    const block = stats(blockSamples);
    result.set(
      `echo_p50=${echo.p50.toFixed(3)}ms echo_p99=${echo.p99.toFixed(3)}ms ` +
        `command_p50=${command.p50.toFixed(3)}ms command_p99=${command.p99.toFixed(3)}ms ` +
        `chunk_p50=${chunk.p50.toFixed(3)}ms chunk_p99=${chunk.p99.toFixed(3)}ms ` +
        `chunk64_p50=${bigChunk.p50.toFixed(3)}ms chunk64_p99=${bigChunk.p99.toFixed(3)}ms ` +
        `block_p50=${block.p50.toFixed(3)}ms block_p99=${block.p99.toFixed(3)}ms`,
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
