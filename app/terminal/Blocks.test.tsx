import { expect, open, test } from "nsh/test";

import {
  BlockStore,
  buildBlockContext,
  Osc133Parser,
  type CommandBlock,
} from "./blocks";

const ESC = "\x1b";
const BEL = "\x07";
const ST = `${ESC}\\`;

function feedAll(store: BlockStore, text: string, step = 1) {
  for (let i = 0; i < text.length; i += step) {
    store.feed(text.slice(i, i + step));
  }
}

test("parses OSC 133 blocks split across single-character chunks", () => {
  const store = new BlockStore({ now: () => 1000 });
  const transcript =
    `${ESC}]133;A${BEL}user@host$ ${ESC}]133;B${BEL}` +
    `echo hi\r\n${ESC}]133;C${BEL}hi\r\n${ESC}]133;D;0${BEL}tail`;
  feedAll(store, transcript);
  expect(store.blocks.length).toBe(1);
  const block = store.blocks[0];
  expect(block.prompt).toBe("user@host$ ");
  expect(block.command).toBe("echo hi");
  expect(block.output).toBe("hi");
  expect(block.exitCode).toBe(0);
  expect(block.state).toBe("done");
  expect(block.startedAt).toBe(1000);
  expect(block.endedAt).toBe(1000);
});

test("handles ST terminators, params, multiple blocks and exit codes", () => {
  const store = new BlockStore();
  store.feed(
    `${ESC}]133;A${ST}$ ${ESC}]133;B;aid=1${ST}sleep 1\r\n` +
      `${ESC}]133;C${ST}out\r\n${ESC}]133;D;42;aid=1${ST}` +
      `${ESC}]133;A${ST}$ ${ESC}]133;B${ST}printf 'é\\n'\r\n` +
      `${ESC}]133;C${ST}é\r\n${ESC}]133;D;0${BEL}`,
  );
  expect(store.blocks.length).toBe(2);
  expect(store.blocks[0].command).toBe("sleep 1");
  expect(store.blocks[0].output).toBe("out");
  expect(store.blocks[0].exitCode).toBe(42);
  expect(store.blocks[1].command).toBe("printf 'é\\n'");
  expect(store.blocks[1].output).toBe("é");
  expect(store.blocks[1].exitCode).toBe(0);
});

test("strips other escape sequences from captured block text", () => {
  const store = new BlockStore();
  store.feed(
    `${ESC}]133;A${BEL}${ESC}[32m$${ESC}[0m ${ESC}]133;B${BEL}` +
      `printf '\\033[31mX\\033[0m'\r\n${ESC}]133;C${BEL}` +
      `${ESC}[31mRED${ESC}[0m${ESC}]0;title${BEL}${ESC}[?2004h${ESC}]8;;https://x${BEL}` +
      `${ESC}]133;D;0${BEL}`,
  );
  const block = store.blocks[0];
  expect(block.prompt).toBe("$ ");
  expect(block.command).toBe("printf '\\033[31mX\\033[0m'");
  expect(block.output).toBe("RED");
  expect(block.output.includes(ESC)).toBe(false);
});

test("drops unknown and oversized OSC payloads without leaking text", () => {
  const parser = new Osc133Parser();
  const items = parser.feed(
    `a${ESC}]0;Build${BEL}b${ESC}]${"x".repeat(5000)}${BEL}c`,
  );
  const text = items
    .filter((item) => item.type === "text")
    .map((item) => (item.type === "text" ? item.text : ""))
    .join("");
  expect(text).toBe("abc");
});

test("keeps Unicode output intact across chunks", () => {
  const store = new BlockStore();
  feedAll(
    store,
    `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}echo 终端 ${ESC}]133;C${BEL}终端 é 😀\r\n${ESC}]133;D;0${BEL}`,
  );
  expect(store.blocks[0].output).toBe("终端 é 😀");
});

test("bounds block count and per-field text", () => {
  const store = new BlockStore({ maxBlocks: 2, maxTextChars: 4 });
  for (let i = 0; i < 3; i += 1) {
    store.feed(
      `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}cmd${i}${ESC}]133;C${BEL}abcdefgh${ESC}]133;D;${i}${BEL}`,
    );
  }
  expect(store.blocks.length).toBe(2);
  expect(store.blocks[0].id).toBe(2);
  expect(store.blocks[1].id).toBe(3);
  expect(store.blocks[0].command).toBe("cmd1");
  expect(store.blocks[1].command).toBe("cmd2");
  expect(store.blocks[1].output).toBe("abcd");
  expect(store.blocks[1].outputTruncated).toBe(true);
  expect(store.blocks[1].exitCode).toBe(2);
});

test("caps total captured text across blocks", () => {
  const store = new BlockStore({ maxBlocks: 10, maxTextChars: 8, maxTotalChars: 24 });
  for (let i = 0; i < 3; i += 1) {
    store.feed(
      `${ESC}]133;A${BEL}$${ESC}]133;B${BEL}cmd${i}${ESC}]133;C${BEL}abcdefgh${ESC}]133;D;0${BEL}`,
    );
  }
  expect(store.blocks.length).toBe(1);
  expect(store.blocks[0].command).toBe("cmd2");
});

test("rejects out-of-range exit codes and D before the prompt ends", () => {
  const store = new BlockStore();
  store.feed(`${ESC}]133;A${BEL}$${ESC}]133;D;1${BEL}`);
  expect(store.blocks[0].state).toBe("prompt");
  expect(store.blocks[0].exitCode).toBe(null);
  store.feed(`${ESC}]133;B${BEL}one${ESC}]133;C${BEL}out${ESC}]133;D;300${BEL}`);
  expect(store.blocks[0].state).toBe("done");
  expect(store.blocks[0].exitCode).toBe(0);
  store.feed(
    `${ESC}]133;A${BEL}$${ESC}]133;B${BEL}two${ESC}]133;C${BEL}${ESC}]133;D;255${BEL}`,
  );
  expect(store.blocks[1].exitCode).toBe(255);
});

test("handles markers out of order and missing markers", () => {
  const store = new BlockStore({ now: () => 1 });
  store.feed(`plain${ESC}]133;D;0${BEL}tail`);
  expect(store.blocks.length).toBe(0);

  // A new A finalizes an unfinished block without an exit code.
  store.feed(
    `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}one\r\n${ESC}]133;C${BEL}out` +
      `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}two${ESC}]133;C${BEL}ok${ESC}]133;D;7${BEL}`,
  );
  expect(store.blocks.length).toBe(2);
  expect(store.blocks[0].state).toBe("done");
  expect(store.blocks[0].exitCode).toBe(null);
  expect(store.blocks[0].output).toBe("out");
  expect(store.blocks[1].exitCode).toBe(7);
  expect(store.snapshot()[1].command).toBe("two");
});

test("builds explicit AI context with current block first and clipped output", () => {
  const block = (
    id: number,
    command: string,
    output: string,
    state: CommandBlock["state"],
  ): CommandBlock => ({
    id,
    prompt: "$",
    command,
    output,
    exitCode: 0,
    state,
    startedAt: 0,
    endedAt: null,
    outputTruncated: false,
    executedAt: null,
    origin: "user",
    approval: null,
    aiExplain: null,
    starred: false,
    progress: null,
    programStatus: null,
    programApp: null,
    programTitle: null,
    programMessage: null,
    programKind: null,
  });
  const blocks = [
    block(1, "one", "a".repeat(20), "done"),
    block(2, "two", "bb", "done"),
    block(3, "three", "cc", "running"),
    block(4, "four", "dd", "done"),
  ];
  const context = buildBlockContext(blocks, {
    currentId: 3,
    recent: 2,
    maxOutputChars: 5,
  });
  expect(context.map((entry) => entry.id)).toEqual([3, 2, 4]);
  expect(context[0].command).toBe("three");
  expect(context[0].untrusted).toBe(true);
  expect(buildBlockContext(blocks, { currentId: 1, recent: 3, maxOutputChars: 5 })[0].output)
    .toBe("aaaaa…");
  expect(
    buildBlockContext(blocks, { currentId: 1, recent: 0, maxCommandChars: 2 })[0].command,
  ).toBe("on…");
});

test("real bash OSC 133 integration produces command blocks", async () => {
  const app = await open("./BlocksFixture.tsx", { width: 800, height: 500 });
  await app.press("id:run");
  await app.waitUntil(
    () => {
      const text = app.texts("id:result")[0] ?? "";
      return text !== "idle" && text !== "running";
    },
    { timeout: 30000 },
  );
  const raw = app.texts("id:result")[0];
  expect(raw.startsWith("error=")).toBe(false);
  const blocks = JSON.parse(raw) as Array<{
    prompt: string;
    command: string;
    output: string;
    exitCode: number | null;
  }>;
  expect(blocks.length).toBeGreaterThanOrEqual(3);
  expect(blocks[0].command).toBe("printf 'BLOCK_A\\n'");
  expect(blocks[0].output).toBe("BLOCK_A");
  expect(blocks[0].exitCode).toBe(0);
  expect(blocks[1].command).toBe("sh -c 'exit 42'");
  expect(blocks[1].output).toBe("");
  expect(blocks[1].exitCode).toBe(42);
  expect(blocks[2].output).toBe("RED");
  expect(blocks[2].exitCode).toBe(0);
  // User PROMPT_COMMAND (array form) still runs: PS1's marker survives in
  // the prompt, while its printed output stays outside blocks and prompt.
  expect(blocks[0].prompt).toContain("USER_PROMPT_TWO");
  expect(blocks[0].prompt).not.toContain("USER_PROMPT_ONE");
  expect(blocks.every((block) => !block.output.includes("USER_PROMPT"))).toBe(true);
}, 60_000);

test("revision tracks changes and recentBlocks returns only the newest N", () => {
  const store = new BlockStore({ now: () => 500 });
  expect(store.revision).toBe(0);
  expect(store.recentBlocks(10)).toEqual([]);
  store.feed(`${ESC}]133;A${BEL}$ `);
  expect(store.activeState).toBe("prompt");
  store.feed(`${ESC}]133;B${BEL}`);
  expect(store.activeState).toBe("command");
  const afterPrompt = store.revision;
  expect(afterPrompt).toBeGreaterThan(0);
  for (let i = 1; i <= 4; i += 1) {
    store.feed(
      `${ESC}]133;B${BEL}cmd${i}${ESC}]133;C${BEL}out${i}${ESC}]133;D;${i}${BEL}` +
        (i < 4 ? `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}` : ""),
    );
  }
  const rev = store.revision;
  expect(rev).toBeGreaterThan(afterPrompt);
  // recentBlocks does not build or replace the full cached list.
  const recent = store.recentBlocks(2);
  expect(recent.map((block) => block.id)).toEqual([3, 4]);
  expect(recent.map((block) => block.command)).toEqual(["cmd3", "cmd4"]);
  expect(recent[1].state).toBe("done");
  // Unchanged done blocks keep a stable materialized identity so keyed rows
  // are not recomputed on every throttled revision tick.
  const again = store.recentBlocks(2);
  expect(again[0]).toBe(recent[0]);
  expect(again[1]).toBe(recent[1]);
  // Text outside a block leaves the revision alone.
  store.feed("plain startup banner");
  expect(store.revision).toBe(rev);
  expect(store.recentBlocks(0)).toEqual([]);
  expect(store.recentBlocks(100).length).toBe(4);
  expect(store.activeState).toBeNull();
});

test("staged command metadata expires, clears on refusal and never leaks", () => {
  let now = 1000;
  const store = new BlockStore({ now: () => now });
  // Staged with no prompt block: attaches to the next A.
  expect(
    store.stageCommand({ origin: "agent", approval: { decision: "allow", actor: "a", at: 1 } }),
  ).toBeNull();
  store.feed(`${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}echo one${ESC}]133;C${BEL}${ESC}]133;D;0${BEL}`);
  expect(store.blocks[0].origin).toBe("agent");
  expect(store.blocks[0].approval?.decision).toBe("allow");

  // Staged on an active prompt block: clearStagedCommand restores it.
  store.feed(`${ESC}]133;A${BEL}$ `);
  expect(
    store.stageCommand({ origin: "nl_confirmed", approval: { decision: "allow", actor: "b", at: 2 } }),
  ).toBe(2);
  expect(store.blockById(2)?.origin).toBe("nl_confirmed");
  store.clearStagedCommand();
  expect(store.blockById(2)?.origin).toBe("user");
  expect(store.blockById(2)?.approval).toBeNull();

  // Pending meta expires after the TTL when no prompt block is active.
  store.feed(`${ESC}]133;B${BEL}done${ESC}]133;C${BEL}${ESC}]133;D;0${BEL}`);
  expect(store.activeState).toBeNull();
  now = 5000;
  store.stageCommand({ origin: "agent", approval: { decision: "allow", actor: "c", at: 3 } });
  now = 5000 + 10_001;
  store.feed(`${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}x${ESC}]133;C${BEL}${ESC}]133;D;0${BEL}`);
  expect(store.blocks[1].origin).toBe("user");
  expect(store.blocks[1].approval).toBeNull();
});

test("updateBlock reports false when the budget evicts the updated block", () => {
  const store = new BlockStore({ maxBlocks: 10, maxTextChars: 8, maxTotalChars: 24 });
  store.feed(`${ESC}]133;A${BEL}$${ESC}]133;B${BEL}cmd${ESC}]133;C${BEL}abc${ESC}]133;D;0${BEL}`);
  store.feed(`${ESC}]133;A${BEL}$${ESC}]133;B${BEL}cmd${ESC}]133;C${BEL}abc${ESC}]133;D;0${BEL}`);
  // Block 1 is the oldest; adding a large explanation evicts it.
  expect(
    store.updateBlock(1, {
      aiExplain: { provider: "ollama", model: "m", text: "x".repeat(30), createdAt: 1 },
    }),
  ).toBe(false);
  expect(store.blockById(1)).toBeNull();
});
