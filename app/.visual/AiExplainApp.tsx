import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AppConfig,
} from "../settings/config";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { TerminalWorkspace, type TrustPersistence } from "../terminal/workspace";

const config = signal<AppConfig>({
  ...DEFAULT_CONFIG,
  ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "llama3.2" },
});
const files = new Map<string, string>();
const memory: TrustPersistence = {
  read: (name) => files.get(name) ?? null,
  write: (name, content) => {
    files.set(name, content);
    return name;
  },
};
const workspace = new TerminalWorkspace({
  trustPersistence: memory,
  aiEnv: {},
  aiFetch: () =>
    Promise.resolve(
      new Response(
        JSON.stringify({ message: { content: "Likely cause: test failure." } }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ),
});
workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
const initialSession = workspace.sessionFor("terminal");
workspace.plugins.authorization.allow("demo", "blocks.read");
workspace.plugins.authorization.allow("demo", "ai.explain", `session:${initialSession?.id ?? "s1"}`);

// Wait until the capture harness has cleaned the prompt and produced one
// finished command block, then ask the host to explain that block through the
// public extension API so the confirmation overlay is shown over a clean
// terminal with the captured command visible. Nothing is approved during
// capture and no network request is made.
let commandSent = false;
const explainTimer = setInterval(() => {
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  void session.text("terminal").then((text) => {
    const ready =
      /^scanline\$\s*$/m.test(text) && !text.includes("PROMPT_COMMAND");
    if (!ready) return;
    if (!commandSent) {
      commandSent = true;
      session.send("cat /nonexistent-scanline-proof\n");
      return;
    }
    if (!text.includes("No such file or directory")) return;
    const recent = workspace.plugins.api.blocks.recent("demo", session.id, 5);
    const target = [...recent]
      .reverse()
      .find(
        (block) =>
          block.state === "done" &&
          block.command === "cat /nonexistent-scanline-proof",
      );
    if (target === undefined) return;
    const outcome = workspace.plugins.api.ai.explain(
      "demo",
      session.id,
      target.id,
      "explain this failure for me",
    );
    if (outcome === "pending") clearInterval(explainTimer);
  });
}, 150);

mount(() => (
  <Window
    id="main"
    title="Scanline"
    defaultSize={{ width: 1240, height: 710 }}
    titleBar={{ style: "hidden", height: 36 }}
  >
    <TerminalScreen workspace={workspace} config={config} />
  </Window>
));
