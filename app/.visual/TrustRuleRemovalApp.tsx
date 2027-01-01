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
  ai: { ...DEFAULT_AI_CONFIG },
});
const files = new Map<string, string>();
const memory: TrustPersistence = {
  read: (name) => files.get(name) ?? null,
  write: (name, content) => {
    files.set(name, content);
    return name;
  },
};
const workspace = new TerminalWorkspace({ trustPersistence: memory });
workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
const seeded = workspace.addTrustRule("^cargo (build|test)$", "global", "approval");
const ruleId = seeded.ok ? seeded.rule.id : "";

// Wait until the capture harness has cleaned the prompt and the shell is
// idle at an empty prompt, then ask to revoke the seeded rule through the
// public extension API so the removal confirmation overlay is shown over a
// clean terminal.
const ruleTimer = setInterval(() => {
  const session = workspace.sessionFor("terminal");
  if (session === undefined || ruleId === "") return;
  void session.text("terminal").then((text) => {
    const ready =
      /^scanline\$\s*$/m.test(text) && !text.includes("PROMPT_COMMAND");
    if (!ready) return;
    const outcome = workspace.plugins.api.trust.requestRuleRemoval(
      "demo",
      ruleId,
    );
    if (outcome === "pending") clearInterval(ruleTimer);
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
