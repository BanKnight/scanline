import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AiConfig,
  type AppConfig,
} from "../settings/config";
import { Button } from "../ui/Button";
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

function setAi(ai: Partial<AiConfig>) {
  config.update((current) => ({
    ...current,
    ai: { ...DEFAULT_AI_CONFIG, ...ai },
  }));
}

function TrustFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-row">
        <View class="w-[138px] shrink-0 flex-col gap-1 border-r border-sep bg-elevated p-2">
          <Button
            label="push"
            size="sm"
            testID="fixture-approve-push"
            onPress={() => {
              workspace.requestApproval("terminal", {
                command: "git push --force origin main",
                source: "agent",
                actor: "agent plugin",
                task: "push local 3 commits",
              });
            }}
          />
          <Button
            label="echo"
            size="sm"
            testID="fixture-approve-echo"
            onPress={() => {
              workspace.requestApproval("terminal", {
                command: "echo APPROVED_$((40+2))",
                source: "ai",
                actor: "AI assistant",
                origin: "nl_confirmed",
                task: "print the answer",
              });
            }}
          />
          <Button
            label="ollama"
            size="sm"
            testID="fixture-ollama"
            onPress={() => setAi({ provider: "ollama", model: "llama3.2" })}
          />
          <Button
            label="rules"
            size="sm"
            testID="fixture-rules"
            onPress={() => workspace.openTrustRules()}
          />
          <Button
            label="wide"
            size="sm"
            testID="fixture-wide-rule"
            onPress={() => workspace.addTrustRule(".*", "global")}
          />
          <Button
            label="manual"
            size="sm"
            testID="fixture-manual-rule"
            onPress={() => workspace.addTrustRule("^echo RULE_$", "global")}
          />
          <Text testID="fixture-rules-count">
            {`rules:${workspace.trustRules().length}`}
          </Text>
          <Text testID="fixture-audit-count">
            {`audit:${workspace.auditEvents().length}`}
          </Text>
        </View>
        <TerminalScreen workspace={workspace} config={config} />
      </View>
    </Window>
  );
}

mount(() => <TrustFixture />);
