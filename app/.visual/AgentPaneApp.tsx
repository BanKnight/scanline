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

// Wait for the capture harness to clean the prompt, then open the agent pane
// beside the terminal and show the step stream plus an inline approval card.
const paneTimer = setInterval(() => {
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  void session.text("terminal").then((text) => {
    const ready =
      /^scanline\$\s*$/m.test(text) && !text.includes("PROMPT_COMMAND");
    if (!ready) return;
    clearInterval(paneTimer);
    session.updateTitle("dev");
    workspace.openAgentPane("terminal");
    session.reportProtocol({
      kind: "agent-status",
      agentId: "claude-code",
      status: "working",
      action: "重构 grid.rs 测试桩",
    });
    session.reportProtocol({
      kind: "agent-step",
      kindOfStep: "done",
      text: "读取 scanline-core/src/grid.rs（128 行）",
    });
    session.reportProtocol({
      kind: "agent-step",
      kindOfStep: "done",
      text: "生成性能基准方案",
    });
    session.reportProtocol({ kind: "agent-tokens", count: 41200 });
    workspace.requestApproval("terminal", {
      command: "cargo bench --bench latency",
      source: "agent",
      actor: "Claude Code",
      origin: "agent",
      task: "",
      inline: true,
      agentSessionId: session.id,
    });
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
