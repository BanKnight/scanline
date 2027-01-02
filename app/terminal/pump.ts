import type { ProtocolEvent } from "./agent";
import { BlockStore, type Osc133Event } from "./blocks";
import { PasteModeTracker } from "./paste";

/**
 * The single TSX output pipeline shared by the terminal screen and the
 * latency fixture: one streaming UTF-8 decode per PTY chunk, then bracketed
 * paste tracking and command-block capture on the decoded text. Keeping the
 * pipeline in one place stops the benchmark from drifting away from the code
 * it measures.
 */
export class OutputPipeline {
  private readonly decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  readonly pasteMode = new PasteModeTracker();
  readonly blocks: BlockStore;

  constructor(
    blocks: BlockStore = new BlockStore(),
    private readonly onProtocol?: (event: ProtocolEvent) => void,
    private readonly onOsc133?: (event: Osc133Event) => void,
  ) {
    this.blocks = blocks;
  }

  /** Decodes and feeds one PTY output chunk; returns the text to display. */
  push(chunk: Uint8Array): string {
    const text = this.decoder.decode(chunk, { stream: true });
    this.process(text);
    return text;
  }

  /** Flushes a trailing partial UTF-8 sequence at end of stream. */
  flush(): string {
    const text = this.decoder.decode();
    this.process(text);
    return text;
  }

  private process(text: string): void {
    if (text.length === 0) return;
    this.pasteMode.feed(text);
    const items = this.blocks.feed(text);
    const onProtocol = this.onProtocol;
    const onOsc133 = this.onOsc133;
    for (const item of items) {
      if (item.type === "event") {
        onOsc133?.(item.event);
      } else if (item.type === "protocol" && onProtocol !== undefined) {
        const event = item.event;
        // Parsed OSC is untrusted terminal output; host-hook `reportProtocol`
        // calls never carry this flag.
        onProtocol(
          event.kind === "agent-ask"
            ? { ...event, inBand: true }
            : event,
        );
      }
    }
  }
}
