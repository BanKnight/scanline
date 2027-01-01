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

test("Ctrl+K lists sections, runs commands and closes back to the focused pane", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  expect(app.shows("id:palette-header-ai")).toBe(true);
  expect(app.shows("id:palette-header-commands")).toBe(true);
  expect(app.shows("id:palette-header-plugins")).toBe(false);
  expect(app.shows("id:palette-header-snippets")).toBe(true);
  expect(texts(app)).toContain("Commands");
  expect(texts(app)).toContain("Snippets");
  expect(texts(app)).toContain("New terminal tab");
  expect(texts(app)).toContain("Search terminal");
  expect(texts(app)).toContain("Greet");
  expect(texts(app)).toContain("Echo hello");
  expect(texts(app)).toContain("↑↓ select · Enter run · Esc close");
  expect(app.texts("id:palette-footer-ai").join("")).toContain(
    "AI not configured",
  );

  await app.press("id:palette-close");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });

  await app.press("id:palette-toggle-terminal");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "search");
  await app.waitUntil(() => app.shows("id:palette-row-cmd-search"), {
    timeout: 5000,
  });
  expect(app.shows("id:palette-row-snippet-greet")).toBe(false);
  // The matching command is preselected; arrow navigation wraps through the
  // pinned AI row and back before activating search.
  await app.keyboard.press("down");
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  expect(app.shows("id:palette")).toBe(false);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "new terminal tab");
  await app.waitUntil(() => app.shows("id:palette-row-cmd-new-tab"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.shows("id:palette")).toBe(false);
});

test("snippets insert parameterless commands and validate parameter forms", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  // Parameterless snippet: Enter inserts into the prompt and closes the
  // palette; it does not execute until the user submits the line.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "SNIPPET_");
  await app.waitUntil(() => app.shows("id:palette-row-snippet-hello"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.includes("echo SNIPPET_$((40+2))")),
    { timeout: 5000 },
  );
  expect(texts(app)).not.toContain("SNIPPET_42");
  await app.type("id:terminal", NL);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("SNIPPET_42")),
    { timeout: 5000 },
  );

  // Parameterized snippet: empty parameter disables insert and Esc backs out
  // to the result list before closing the palette.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "Touch path");
  await app.waitUntil(() => app.shows("id:palette-row-snippet-touch"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-snippet-form"), {
    timeout: 5000,
  });
  expect(app.shows("id:palette-snippet-incomplete")).toBe(true);
  expect(app.enabled("id:palette-snippet-insert")).toBe(false);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:palette-snippet-form"), {
    timeout: 5000,
  });
  expect(app.shows("id:palette")).toBe(true);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "Touch path");
  await app.waitUntil(() => app.shows("id:palette-row-snippet-touch"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-snippet-form"), {
    timeout: 5000,
  });
  await app.type("id:palette-snippet-param-path", "notes.txt");
  await app.waitUntil(
    () =>
      app.texts("id:palette-snippet-preview").join("") ===
      "printf 'TOUCHED_%s\\n' notes.txt",
    { timeout: 5000 },
  );
  expect(app.enabled("id:palette-snippet-insert")).toBe(true);
  await app.press("id:palette-snippet-insert");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.waitUntil(
    () =>
      app
        .texts()
        .some((text) => text.includes("printf 'TOUCHED_%s\\n' notes.txt")),
    { timeout: 5000 },
  );
  // Submitting clears the prompt before the next snippet test.
  await app.type("id:terminal", NL);
  await app.waitUntil(
    () =>
      app.texts().some(
        (text) => text.includes("TOUCHED_notes.txt") && !text.includes("printf"),
      ),
    { timeout: 5000 },
  );

  // Defaults prefill the form; editing a parameter updates the preview.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "Greet");
  await app.waitUntil(() => app.shows("id:palette-row-snippet-greet"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-snippet-form"), {
    timeout: 5000,
  });
  expect(app.value("id:palette-snippet-param-name")).toBe("world");
  expect(app.texts("id:palette-snippet-preview").join("")).toBe(
    "echo hello world",
  );
  await app.clear("id:palette-snippet-param-name");
  await app.type("id:palette-snippet-param-name", "Ada");
  await app.waitUntil(
    () => app.texts("id:palette-snippet-preview").join("") === "echo hello Ada",
    { timeout: 5000 },
  );
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("echo hello Ada")),
    { timeout: 5000 },
  );
});

test("palette searches recent command blocks and opens the blocks drawer", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.type(
    "id:terminal",
    `${fakeBlock("echo FINDME_$((40+2))", "needle output", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("needle output")),
    { timeout: 5000 },
  );

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "FINDME");
  await app.waitUntil(() => app.shows("id:palette-row-block-1"), {
    timeout: 5000,
  });
  expect(app.texts("id:palette-row-block-1").join("")).toContain("FINDME");
  expect(app.shows("id:palette-header-blocks")).toBe(true);
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  expect(app.texts("id:block-cmd-1").join("")).toContain("FINDME");
});

test("natural-language generation previews, gates run and handles invalid replies", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: (request) => {
        const body = request.body ?? "";
        if (body.includes("run release")) {
          return {
            body: {
              message: { content: "echo NL_RUN_$((40+2))" },
            },
          };
        }
        if (body.includes("invalid")) {
          return {
            body: { message: { content: "echo one\necho two" } },
          };
        }
        return {
          body: {
            message: { content: "```bash\necho NL_DONE_$((40+2))\n```" },
          },
        };
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  // Unconfigured: the AI row explains how to configure and does not request.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "list files");
  await app.waitUntil(() => app.shows("id:palette-row-ai"), { timeout: 5000 });
  expect(app.texts("id:palette-row-ai").join("")).toContain("AI not configured");
  await app.keyboard.press("enter");
  expect(app.shows("id:palette")).toBe(true);
  expect(app.requests().length).toBe(0);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });

  await app.press("id:fixture-ollama");
  await app.waitUntil(() => app.shows("id:status-ai"), { timeout: 5000 });

  // Generate -> preview -> Insert: the command only reaches the prompt.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "list files");
  await app.waitUntil(() => app.shows("id:palette-row-ai"), { timeout: 5000 });
  expect(app.texts("id:palette-row-ai").join("")).toContain("Ollama · llama3.2");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-ai-command"), {
    timeout: 5000,
  });
  expect(app.texts("id:palette-ai-card").join("")).toContain(
    "AI command preview (needs confirmation)",
  );
  expect(app.texts("id:palette-ai-command").join("")).toBe(
    "echo NL_DONE_$((40+2))",
  );
  expect(app.requests().length).toBe(1);
  const firstBody = JSON.parse(app.requests()[0]!.body ?? "{}");
  expect(firstBody.messages[1].content).toBe('{"request":"list files"}');
  await app.press("id:palette-ai-insert");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.includes("echo NL_DONE_$((40+2))")),
    { timeout: 5000 },
  );
  expect(texts(app)).not.toContain("NL_DONE_42");
  await app.type("id:terminal", NL);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("NL_DONE_42")),
    { timeout: 5000 },
  );

  // Generate -> Run…: opens the confirmation overlay; cancelling runs nothing.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "run release");
  await app.waitUntil(() => app.shows("id:palette-row-ai"), { timeout: 5000 });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-ai-command"), {
    timeout: 5000,
  });
  expect(app.texts("id:palette-ai-command").join("")).toBe(
    "echo NL_RUN_$((40+2))",
  );
  await app.press("id:palette-ai-run");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(app.shows("id:palette")).toBe(false);
  expect(texts(app)).toContain("Run this AI-generated command?");
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "echo NL_RUN_$((40+2))",
  );
  await app.press("id:paste-cancel-terminal");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(texts(app)).not.toContain("NL_RUN_42");

  // Repeating and confirming runs it through the same gate.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "run release");
  await app.waitUntil(() => app.shows("id:palette-row-ai"), { timeout: 5000 });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-ai-command"), {
    timeout: 5000,
  });
  await app.press("id:palette-ai-run");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("NL_RUN_42")),
    { timeout: 5000 },
  );

  // A multi-line reply is rejected before it can be previewed or run.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "invalid");
  await app.waitUntil(() => app.shows("id:palette-row-ai"), { timeout: 5000 });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-ai-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:palette-ai-error").join("")).toContain(
    "single safe command",
  );
  expect(app.shows("id:palette-ai-command")).toBe(false);
  await app.press("id:palette-ai-back");
  await app.waitUntil(() => !app.shows("id:palette-ai-error"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
});

test("palette refuses insertion while the prompt has text or a child owns the terminal", async () => {
  const app = await open("./AiFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  // Text already typed at the prompt would be prepended to the snippet, so
  // inserting is refused instead of executing something other than previewed.
  await app.type("id:terminal", "echo");
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "Show files");
  await app.waitUntil(() => app.shows("id:palette-row-snippet-show"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-error"), { timeout: 5000 });
  expect(app.texts("id:palette-error").join("")).toContain("clear the prompt");
  expect(app.shows("id:palette")).toBe(true);
  expect(texts(app)).not.toContain("echo ls -la");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.wait(100);
  await app.keyboard.press("ctrl+c");
  await app.wait(150);

  // A foreground child (here sleep) owns the PTY even though OSC 133 may be
  // idle; injection stays disabled until the shell is foreground again.
  await app.type("id:terminal", `sleep 3${NL}`);
  await app.wait(400);
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "Show files");
  await app.waitUntil(() => app.shows("id:palette-row-snippet-show"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-error"), { timeout: 5000 });
  expect(app.texts("id:palette-error").join("")).toContain("clear the prompt");
  expect(app.shows("id:palette")).toBe(true);
  await app.keyboard.press("escape");
});

test("palette is localized and stays within a compact window", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
  });
  await app.waitUntil(
    () => app.texts().some((text) => text === "运行中" || text === "Running"),
    { timeout: 10000 },
  );
  await app.setViewport(420, 720);
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  expect(app.shows("label:命令面板")).toBe(true);
  expect(texts(app)).toContain("命令");
  expect(texts(app)).toContain("片段");
  expect(texts(app)).toContain("新建终端标签");
  expect(texts(app)).toContain("搜索终端");
  expect(texts(app)).toContain("↑↓ 选择 · Enter 运行 · Esc 关闭");
  const card = app.layout("id:palette-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(420);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(720);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
});

test("AI run reports a clear-prompt error while the prompt has text", async () => {
  const app = await open("./AiFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: {
        body: { message: { content: "echo NL_GATED_$((40+2))" } },
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:fixture-ollama");
  await app.waitUntil(() => app.shows("id:status-ai"), { timeout: 5000 });
  await app.type("id:terminal", "echo PARTIAL");

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "list files");
  await app.waitUntil(() => app.shows("id:palette-row-ai"), { timeout: 5000 });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:palette-ai-command"), {
    timeout: 5000,
  });
  await app.press("id:palette-ai-run");
  await app.waitUntil(() => app.shows("id:palette-ai-action-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:palette-ai-action-error").join("")).toContain(
    "clear the prompt",
  );
  expect(app.shows("id:paste-confirm-terminal")).toBe(false);
  await app.press("id:palette-ai-insert");
  await app.waitUntil(() => app.shows("id:palette-ai-action-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:palette-ai-action-error").join("")).toContain(
    "clear the prompt",
  );
  expect(texts(app)).not.toContain("NL_GATED_42");
});

test("plugin commands appear in the palette, filter and run through the kernel", async () => {
  const app = await open("./PluginPaletteFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  expect(app.shows("id:palette-header-plugins")).toBe(true);
  await app.waitUntil(() => app.shows("id:palette-row-plugin-demo-hello"), {
    timeout: 5000,
  });
  // Core-contributed built-ins stay in Commands, not in the Plugins group.
  expect(app.shows("id:palette-row-cmd-search")).toBe(true);
  expect(app.shows("id:palette-row-plugin-new-tab")).toBe(false);
  // The plugin title is sanitized before display; the owner labels the row.
  expect(app.texts("id:palette-row-plugin-demo-hello").join("")).toContain(
    "Plugin hello",
  );
  expect(app.texts("id:palette-row-plugin-demo-hello").join("")).not.toContain(
    "\u0007",
  );
  expect(app.texts("id:palette-row-plugin-demo-hello").join("")).toContain(
    "Plugin · demo",
  );

  // Search matches title, id and owner; a mismatching query hides the row.
  await app.type("id:palette-input", "demo");
  await app.waitUntil(() => app.shows("id:palette-row-plugin-demo-hello"), {
    timeout: 5000,
  });
  await app.type("id:palette-input", "zzz-no-match");
  await app.waitUntil(() => !app.shows("id:palette-row-plugin-demo-hello"), {
    timeout: 5000,
  });
  await app.press("id:palette-close");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "plugin hello");
  await app.waitUntil(() => app.shows("id:palette-row-plugin-demo-hello"), {
    timeout: 5000,
  });

  // Running closes the palette and invokes the registered handler.
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.shows("id:palette")).toBe(false);
});


test("palette refreshes live when a plugin registers a command while open", async () => {
  const app = await open("./PluginPaletteFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  // The fixture registers `late-hello` from an effect once the palette opens.
  await app.waitUntil(() => app.shows("id:palette-row-plugin-late-hello"), {
    timeout: 5000,
  });
  expect(app.shows("id:palette")).toBe(true);
  expect(app.texts("id:palette-row-plugin-late-hello").join("")).toContain(
    "Late hello",
  );
  await app.press("id:palette-close");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
});
