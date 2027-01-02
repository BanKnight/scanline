import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AppConfig,
} from "../settings/config";
import { Button } from "../ui/Button";
import { agentLabel } from "./agent";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace, type TrustPersistence } from "./workspace";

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

function askInline(command: string) {
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  workspace.requestApproval("terminal", {
    command,
    source: "agent",
    actor: agentLabel(session.agent().agentId),
    origin: "agent",
    task: "",
    inline: true,
    agentSessionId: session.id,
  });
}

function injectTask() {
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  session.reportProtocol({
    kind: "agent-status",
    agentId: "claude-code",
    status: "working",
    action: "重构 grid.rs 测试桩",
  });
  session.reportProtocol({
    kind: "agent-step",
    kindOfStep: "done",
    text: "读取 grid.rs（128 行）",
  });
  session.reportProtocol({
    kind: "agent-step",
    kindOfStep: "done",
    text: "生成性能基准方案",
  });
  session.reportProtocol({ kind: "agent-tokens", count: 41200 });
}

function AgentFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-row">
        <View class="w-[144px] shrink-0 flex-col gap-1 border-r border-sep bg-elevated p-2">
          <Button
            label="open"
            size="sm"
            testID="fixture-agent-open"
            onPress={() => workspace.openAgentPane()}
          />
          <Button
            label="close"
            size="sm"
            testID="fixture-agent-close"
            onPress={() => workspace.closeAgentPane()}
          />
          <Button
            label="codex"
            size="sm"
            testID="fixture-agent-codex"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                workspace.switchAgent(session.id, "codex-cli");
              }
            }}
          />
          <Button
            label="task"
            size="sm"
            testID="fixture-agent-task"
            onPress={injectTask}
          />
          <Button
            label="ask"
            size="sm"
            testID="fixture-agent-ask"
            onPress={() => askInline("cargo bench --bench latency")}
          />
          <Button
            label="danger"
            size="sm"
            testID="fixture-agent-danger"
            onPress={() => askInline("rm -rf /tmp/scanline-agent")}
          />
          <Button
            label="rule"
            size="sm"
            testID="fixture-agent-rule"
            onPress={() => {
              workspace.addTrustRule("^cargo bench --bench latency$", "global");
            }}
          />
          <Button
            label="inband"
            size="sm"
            testID="fixture-agent-inband"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "agent-ask",
                  command: "cargo bench --bench latency",
                  inBand: true,
                });
              }
            }}
          />
          <Button
            label="inband-danger"
            size="sm"
            testID="fixture-agent-inband-danger"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "agent-ask",
                  command: "rm -rf /tmp/scanline-agent-inband",
                  inBand: true,
                });
              }
            }}
          />
          <Button
            label="failed"
            size="sm"
            testID="fixture-agent-failed"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "status",
                  status: "failed",
                  action: "benchmark crashed",
                });
              }
            }}
          />
          <Button
            label="program-working"
            size="sm"
            testID="fixture-program-working"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "program-status",
                  report: {
                    state: "working",
                    id: "",
                    kind: null,
                    progress: 40,
                    app: "terraform",
                    title: "Terraform",
                    message: "Deploying",
                  },
                });
              }
            }}
          />
          <Button
            label="program-blocked"
            size="sm"
            testID="fixture-program-blocked"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "program-status",
                  report: {
                    state: "blocked",
                    id: "plan",
                    kind: "permission",
                    progress: 40,
                    app: null,
                    title: null,
                    message: "Approve?",
                  },
                });
              }
            }}
          />
          <Button
            label="program-done"
            size="sm"
            testID="fixture-program-done"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "program-status",
                  report: {
                    state: "done",
                    id: "",
                    kind: null,
                    progress: null,
                    app: "terraform",
                    title: "Terraform",
                    message: "Applied",
                  },
                });
              }
            }}
          />
          <Button
            label="program-clear"
            size="sm"
            testID="fixture-program-clear"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "program-status",
                  report: {
                    state: "clear",
                    id: "",
                    kind: null,
                    progress: null,
                    app: null,
                    title: null,
                    message: null,
                  },
                });
              }
            }}
          />
          <Button
            label="second-program"
            size="sm"
            testID="fixture-second-program"
            onPress={() => {
              if (workspace.newTab() === null) return;
              const session = workspace.activeSession();
              if (session === null) return;
              const report = () => {
                if (session.status() !== "running") {
                  setTimeout(report, 50);
                  return;
                }
                // Wait past the shell's first prompt: a fresh OSC 133 A drops
                // working/blocked program records.
                setTimeout(() => {
                  session.reportProtocol({
                    kind: "program-status",
                    report: {
                      state: "blocked",
                      id: "",
                      kind: "question",
                      progress: null,
                      app: "editor",
                      title: "Editor",
                      message: "Save changes?",
                    },
                  });
                }, 600);
              };
              report();
            }}
          />
          <Button
            label="huge-tokens"
            size="sm"
            testID="fixture-agent-huge-tokens"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                session.reportProtocol({
                  kind: "agent-tokens",
                  count: 1_000_000_000,
                });
                session.reportProtocol({
                  kind: "agent-tokens",
                  count: 1_000_000_000,
                });
              }
            }}
          />
          <Button
            label="say"
            size="sm"
            testID="fixture-agent-say"
            onPress={() => {
              const session = workspace.sessionFor("terminal");
              if (session !== undefined) {
                workspace.requestAgentInstruction(
                  session.id,
                  "cargo test --release",
                );
              }
            }}
          />
          <Button
            label="radar"
            size="sm"
            testID="fixture-agent-radar"
            onPress={() => workspace.toggleAgentRadar()}
          />
          <Text testID="fixture-session-id">
            {`session:${workspace.sessionFor("terminal")?.id ?? ""}`}
          </Text>
          <Text testID="fixture-audit-count">
            {`audit:${workspace.auditEvents().length}`}
          </Text>
          <Text testID="fixture-audit-channel">
            {`channel:${
              workspace.auditEvents().at(-1)?.channel ?? "host"
            }`}
          </Text>
          <Text testID="fixture-tokens">
            {`tokens:${workspace.tokensToday()}`}
          </Text>
          <Text testID="fixture-program-status">
            {`program:${
              workspace.sessionFor("terminal")?.programStatus() ?? ""
            }`}
          </Text>
          <Text testID="fixture-agent-status">
            {`status:${
              workspace.sessionFor("terminal")?.agent().status ?? ""
            }`}
          </Text>
        </View>
        <TerminalScreen workspace={workspace} config={config} />
      </View>
    </Window>
  );
}

mount(() => <AgentFixture />);
