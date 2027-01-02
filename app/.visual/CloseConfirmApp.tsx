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

// Wait until the capture harness has sent a real foreground command (`sleep
// 30`) into the terminal (captured as a running OSC 133 block and holding the
// PTY foreground), then ask the host to close the terminal so the local close
// confirmation overlay is shown over the running command. The confirmation is
// left open during capture — nothing is closed.
const closeTimer = setInterval(() => {
  if (workspace.closeConfirmRequest() !== null) {
    clearInterval(closeTimer);
    return;
  }
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  if (session.status() !== "running" || session.blockState() !== "running") {
    return;
  }
  workspace.closePanel("terminal");
  if (workspace.closeConfirmRequest() !== null) clearInterval(closeTimer);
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
