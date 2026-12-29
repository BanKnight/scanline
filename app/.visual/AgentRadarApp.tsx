import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AppConfig,
} from "../settings/config";
import { TerminalScreen } from "../terminal/TerminalScreen";
import {
  TerminalWorkspace,
  type TrustPersistence,
} from "../terminal/workspace";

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

// Wait for the clean first prompt, then seed two sessions with agent activity
// (one waiting for an inline approval, one finished) and open the radar.
const radarTimer = setInterval(() => {
  const first = workspace.sessionFor("terminal");
  if (first === undefined) return;
  void first.text("terminal").then((text) => {
    const ready =
      /^scanline\$\s*$/m.test(text) && !text.includes("PROMPT_COMMAND");
    if (!ready) return;
    clearInterval(radarTimer);
    first.updateTitle("dev");
    first.reportProtocol({
      kind: "agent-status",
      agentId: "claude-code",
      status: "waiting-on-user",
      action: "等待审批: cargo bench --bench latency",
    });
    first.reportProtocol({ kind: "agent-tokens", count: 41200 });

    workspace.newTab("terminal");
    const secondWait = setInterval(() => {
      const second = workspace.sessionFor("terminal-2");
      if (second === undefined) return;
      void second.text("terminal-2").then((secondText) => {
        if (!secondText.includes("$")) return;
        clearInterval(secondWait);
        // Let bash's own OSC title land before setting the display title.
        setTimeout(() => {
          second.updateTitle("ssh home");
          second.reportProtocol({
            kind: "agent-status",
            agentId: "codex-cli",
            status: "finished",
            action: "解释 docker logs 失败原因",
          });
          first.updateTitle("dev");
          workspace.selectPanel("terminal");
          workspace.openAgentRadar();
        }, 400);
      });
    }, 150);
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
