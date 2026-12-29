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

// Wait for the clean prompt from the capture harness, then seed rules from
// each origin (approval + manual), a terminal-scoped rule and a wide-match
// warning; then open the trust rules push view.
const rulesTimer = setInterval(() => {
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  void session.text("terminal").then((text) => {
    const ready =
      /^scanline\$\s*$/m.test(text) && !text.includes("PROMPT_COMMAND");
    if (!ready) return;
    clearInterval(rulesTimer);
    workspace.addTrustRule("^git status$", "global");
    workspace.addTrustRule("^cargo (test|check)$", "global");
    workspace.addTrustRule("^docker logs .*$", "terminal");
    workspace.addTrustRule(".*", "global");
    workspace.openTrustRules();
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
