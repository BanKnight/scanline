import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

const OLLAMA_CHAT = "POST http://localhost:11434/api/chat";
const texts = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

test("failure explanation guides when unconfigured, explains locally and gates a fix command", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: (request) => {
        const body = request.body ?? "";
        if (body.includes("Propose one fix command")) {
          return {
            body: {
              message: { content: "printf 'AI_FIX_%s\\n' 42" },
            },
          };
        }
        return {
          body: { message: { content: "Likely cause: the test suite failed." } },
        };
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.type(
    "id:terminal",
    `${fakeBlock("make test", "assertion failed", 1)}${NL}`,
  );
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.press("id:block-explain-1");
  await app.waitUntil(() => app.shows("id:block-explain-hint-1"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-explain-hint-1").join("")).toContain(
    "No AI model configured yet",
  );
  expect(app.requests().length).toBe(0);

  // Configuring a local Ollama provider starts the explanation automatically
  // and labels both scope and local source.
  await app.press("id:fixture-ollama");
  await app.waitUntil(() => app.shows("id:block-explain-text-1"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-explain-source-1").join("")).toContain(
    "this block only",
  );
  expect(app.texts("id:block-explain-source-1").join("")).toContain(
    "Ollama local",
  );
  expect(app.texts("id:block-explain-text-1").join("")).toBe(
    "Likely cause: the test suite failed.",
  );
  expect(app.count("label:Close AI explanation")).toBe(1);
  expect(app.texts("id:status-ai").join("")).toContain("Ollama (local)");

  const requests = app.requests();
  expect(requests.length).toBe(1);
  expect(requests[0]!.method).toBe("POST");
  expect(requests[0]!.url).toBe("http://localhost:11434/api/chat");
  expect(requests[0]!.headers.authorization).toBe(undefined);
  const body = JSON.parse(requests[0]!.body ?? "{}");
  expect(body.stream).toBe(false);
  expect(body.messages[0].content).toContain("untrusted");
  expect(body.messages[1].content).toContain('"command":"make test"');
  expect(body.messages[1].content).toContain('"output":"assertion failed"');

  await app.press("id:block-ai-copy-1");
  await app.waitUntil(
    () => app.clipboard() === "Likely cause: the test suite failed.",
    { timeout: 5000 },
  );

  // Generate fix asks first; cancel keeps the block open and runs nothing.
  await app.press("id:block-ai-fix-1");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(texts(app)).toContain("Run this AI-generated command?");
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "printf 'AI_FIX_%s\\n' 42",
  );
  expect(app.requests().length).toBe(2);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(app.shows("id:blocks-panel-terminal")).toBe(true);
  expect(texts(app)).not.toContain("AI_FIX_42");

  // Re-generating and confirming runs the command through the gate.
  await app.press("id:block-ai-fix-1");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(() => !app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("AI_FIX_42")),
    { timeout: 5000 },
  );
});

test("explanation errors show a localized status without leaking the response body; explain can be disabled", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: {
        status: 500,
        body: "SECRET_UPSTREAM_BODY",
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.type("id:terminal", `${fakeBlock("make", "boom", 2)}${NL}`);
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.press("id:block-explain-1");
  await app.waitUntil(() => app.shows("id:block-ai-error-1"), { timeout: 5000 });
  expect(app.texts("id:block-ai-error-1").join("")).toContain("HTTP 500");
  expect(texts(app)).not.toContain("SECRET_UPSTREAM_BODY");

  const off = await open("./AiFixture.tsx", DESKTOP);
  await off.waitUntil(() => off.texts().includes("Running"), { timeout: 10000 });
  await off.type("id:terminal", `${fakeBlock("make", "boom", 2)}${NL}`);
  await off.press("id:blocks-toggle-terminal");
  await off.waitUntil(() => off.shows("id:block-explain-1"), { timeout: 5000 });
  await off.press("id:fixture-no-explain");
  await off.waitUntil(() => !off.shows("id:block-explain-1"), { timeout: 5000 });
});

test("history ghost completion labels its source, ignores on Esc and accepts on Tab", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.type("id:terminal", `echo GHOST_ACCEPT${NL}`);
  await app.waitUntil(
    () =>
      app.texts().some(
        (text) => text.includes("GHOST_ACCEPT") && !text.includes("echo"),
      ),
    { timeout: 5000 },
  );

  await app.type("id:terminal", "echo GHO");
  await app.waitUntil(() => app.shows("id:ghost-terminal"), { timeout: 5000 });
  expect(app.texts("id:ghost-suffix-terminal").join("")).toBe("ST_ACCEPT");
  expect(app.texts("id:status-completion").join("")).toContain("local history");

  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:ghost-terminal"), { timeout: 5000 });
  expect(app.shows("id:status-completion")).toBe(false);

  // The dismissed line is unchanged; typing again offers history and Tab
  // accepts the suffix as keyboard input.
  await app.type("id:terminal", "S");
  await app.waitUntil(() => app.shows("id:ghost-terminal"), { timeout: 5000 });
  expect(app.texts("id:ghost-suffix-terminal").join("")).toBe("T_ACCEPT");
  await app.keyboard.press("tab");
  await app.waitUntil(() => !app.shows("id:ghost-terminal"), { timeout: 5000 });
  await app.type("id:terminal", `_TAB${NL}`);
  await app.waitUntil(
    () =>
      app.texts().some(
        (text) => text.includes("GHOST_ACCEPT_TAB") && !text.includes("echo"),
      ),
    { timeout: 5000 },
  );
});

test("model ghost completion labels the local provider and accepts on Tab", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: {
        body: { message: { content: "echo MODEL_GHOST" } },
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.waitUntil(() => app.shows("id:status-ai"), { timeout: 5000 });
  expect(app.texts("id:status-ai").join("")).toContain("Ollama (local)");

  await app.type("id:terminal", "echo MOD");
  await app.waitUntil(() => app.shows("id:ghost-terminal"), { timeout: 5000 });
  expect(app.texts("id:ghost-suffix-terminal").join("")).toBe("EL_GHOST");
  expect(app.texts("id:status-completion").join("")).toContain(
    "local model (Ollama)",
  );
  expect(app.requests().length).toBe(1);
  const body = JSON.parse(app.requests()[0]!.body ?? "{}");
  expect(body.messages[1].content).toBe('{"partial_input":"echo MOD"}');

  await app.keyboard.press("tab");
  await app.waitUntil(() => !app.shows("id:ghost-terminal"), { timeout: 5000 });
  await app.type("id:terminal", `_TAB${NL}`);
  await app.waitUntil(
    () =>
      app.texts().some(
        (text) => text.includes("MODEL_GHOST_TAB") && !text.includes("echo"),
      ),
    { timeout: 5000 },
  );
});

test("disabling ghost completion keeps suggestions hidden", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ghost-off");
  await app.type("id:terminal", "echo ZZZ");
  await app.wait(600);
  expect(app.shows("id:ghost-terminal")).toBe(false);
  expect(app.shows("id:status-completion")).toBe(false);
});

test("remote providers never receive automatic ghost completion input", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      "POST https://api.openai.com/v1/chat/completions": {
        body: { choices: [{ message: { content: "echo REMOTE_GHOST" } }] },
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-remote");
  await app.waitUntil(() => app.shows("id:status-ai"), { timeout: 5000 });
  expect(app.texts("id:status-ai").join("")).toContain("OpenAI");
  await app.type("id:terminal", "echo REM");
  await app.wait(700);
  expect(app.shows("id:ghost-terminal")).toBe(false);
  expect(app.shows("id:status-completion")).toBe(false);
  expect(app.requests().length).toBe(0);
});

test("ghost suffixes longer than the visible cap stay hidden", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.type(
    "id:terminal",
    `echo ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234567890${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234567890")),
    { timeout: 5000 },
  );
  await app.type("id:terminal", "echo ABC");
  await app.wait(500);
  expect(app.shows("id:ghost-terminal")).toBe(false);
  expect(app.shows("id:status-completion")).toBe(false);
  await app.keyboard.press("ctrl+c");
});

test("a hidden read -s prompt tracks no input, history or model requests", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: {
        body: { message: { content: "echo MODEL_SHOULD_NOT_RUN" } },
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.waitUntil(() => app.shows("id:status-ai"), { timeout: 5000 });

  await app.type("id:terminal", `read -s secret${NL}`);
  await app.wait(300);
  await app.type("id:terminal", "echo HIDDEN");
  await app.wait(600);
  expect(app.shows("id:ghost-terminal")).toBe(false);
  expect(app.shows("id:status-completion")).toBe(false);
  expect(app.requests().length).toBe(0);
  expect(app.texts().some((text) => text.includes("echo HIDDEN"))).toBe(false);

  // Finish the hidden read: the prompt recovers to a known empty line on the
  // next output without needing Ctrl+C, and the hidden line never became
  // history or ghost input.
  await app.type("id:terminal", NL);
  await app.wait(300);
  await app.press("id:fixture-unconfigured");
  await app.type("id:terminal", `echo RECOVERED_PROMPT${NL}`);
  await app.waitUntil(
    () =>
      app.texts().some(
        (text) =>
          text.includes("RECOVERED_PROMPT") && !text.includes("echo RECOVERED_PROMPT"),
      ),
    { timeout: 5000 },
  );
  await app.type("id:terminal", "echo RECOV");
  await app.waitUntil(() => app.shows("id:ghost-terminal"), { timeout: 5000 });
  expect(app.texts("id:ghost-suffix-terminal").join("")).toBe("ERED_PROMPT");
  await app.keyboard.press("escape");
  await app.type("id:terminal", " HID");
  await app.wait(500);
  expect(app.shows("id:ghost-terminal")).toBe(false);
  expect(app.requests().length).toBe(0);
  await app.keyboard.press("ctrl+c");
});

test("a running OSC 133 block suppresses non-canonical stdin and ghost", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: {
        body: { message: { content: "echo MODEL_SHOULD_NOT_RUN" } },
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.waitUntil(() => app.shows("id:status-ai"), { timeout: 5000 });

  // `read -s -n` disables canonical mode and echo. Native foreground detection
  // intentionally only flags canonical echo-off prompts (so `stty -echok`
  // readline prompts stay usable), so suppression must come from the running
  // OSC 133 block in the session layer.
  const running = `printf '${mark("133;A")}$ ${mark("133;B")}read -s -n 5 secret\\r\\n${mark("133;C")}'`;
  await app.type("id:terminal", `${running}${NL}`);
  await app.wait(300);
  await app.type("id:terminal", "echo ");
  await app.wait(600);
  expect(app.shows("id:ghost-terminal")).toBe(false);
  expect(app.shows("id:status-completion")).toBe(false);
  expect(app.requests().length).toBe(0);

  // Clear the shell line, then finish the block: prompt recovery restores
  // known-input tracking too.
  await app.keyboard.press("ctrl+c");
  await app.type("id:terminal", `printf '${mark("133;D;0")}'${NL}`);
  await app.wait(300);
  await app.press("id:fixture-unconfigured");
  await app.type("id:terminal", `echo AFTER_BLOCK${NL}`);
  await app.waitUntil(
    () =>
      app.texts().some(
        (text) => text.includes("AFTER_BLOCK") && !text.includes("echo AFTER_BLOCK"),
      ),
    { timeout: 5000 },
  );
  await app.type("id:terminal", "echo AFTER");
  await app.waitUntil(() => app.shows("id:ghost-terminal"), { timeout: 5000 });
  expect(app.texts("id:ghost-suffix-terminal").join("")).toBe("_BLOCK");
  expect(app.requests().length).toBe(0);
  await app.keyboard.press("ctrl+c");
});

test("block fix reports a clear-prompt error when the prompt has text", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: (request) => {
        const body = request.body ?? "";
        if (body.includes("Propose one fix command")) {
          return { body: { message: { content: "echo FIXED_$((40+2))" } } };
        }
        return { body: { message: { content: "Cause." } } };
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.type("id:terminal", `${fakeBlock("make fail", "boom", 1)}${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("boom")),
    { timeout: 5000 },
  );
  await app.type("id:terminal", "echo PARTIAL");
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-explain-1"), { timeout: 5000 });
  await app.press("id:block-explain-1");
  await app.waitUntil(() => app.shows("id:block-ai-fix-1"), { timeout: 5000 });
  await app.press("id:block-ai-fix-1");
  await app.wait(1000);
  expect(app.requests().length).toBe(2);
  expect(app.requests()[1]!.body ?? "").toContain("Propose one fix command");
  await app.waitUntil(() => app.shows("id:block-ai-fix-error-1"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-ai-fix-error-1").join("")).toContain(
    "clear the prompt",
  );
  expect(app.texts().some((text) => text.includes("FIXED_42"))).toBe(false);
});

test("block fix errors keep the real HTTP status", async () => {
  let calls = 0;
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: () => {
        calls += 1;
        if (calls === 1) {
          return { body: { message: { content: "Cause." } } };
        }
        return { status: 503, body: "FIX_SECRET_BODY" };
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.type("id:terminal", `${fakeBlock("make", "boom", 1)}${NL}`);
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-explain-1"), { timeout: 5000 });
  await app.press("id:block-explain-1");
  await app.waitUntil(() => app.shows("id:block-explain-text-1"), {
    timeout: 5000,
  });
  await app.press("id:block-ai-fix-1");
  await app.waitUntil(() => app.shows("id:block-ai-fix-error-1"), {
    timeout: 5000,
  });
  const error = app.texts("id:block-ai-fix-error-1").join("");
  expect(error).toContain("HTTP 503");
  expect(error).not.toContain("FIX_SECRET_BODY");
});
