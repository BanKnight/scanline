import { computed, horizontalSizeClass, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_AI_CONFIG, DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for extension execution requests: routes
// `terminals.exec` / `blocks.rerun` through the live workspace trust gate.
const config = signal<AppConfig>({
  ...DEFAULT_CONFIG,
  ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "llama3.2" },
});
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  aiEnv: {},
});
const outcome = signal("idle");
const ruleOutcome = signal("idle");
const writeOutcome = signal("idle");
const sessionOutcome = signal("idle");
const blockDeleteOutcome = signal("idle");
const aiOutcome = signal("idle");
const audit = signal("");
const rules = signal("");
const blockCount = signal(0);
const sessionCount = signal(0);

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
for (const capability of [
  "terminals.exec",
  "terminals.write",
  "blocks.exec",
  "blocks.delete",
  "blocks.read",
  "ai.explain",
]) {
  workspace.plugins.authorization.allow("demo", capability, "session:s1");
}
workspace.plugins.authorization.allow("demo", "sessions.read");
workspace.plugins.authorization.allow("demo", "sessions.write", "workspace");
workspace.plugins.authorization.allow("demo", "sessions.write", "session:s1");
workspace.plugins.authorization.allow("demo", "sessions.write", "session:s2");
workspace.plugins.authorization.allow("demo", "audit.read");
workspace.plugins.authorization.allow("demo", "trust.rules");
workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
workspace.plugins.authorization.allow("demo", "trust.write", "scope:terminal");

function refreshSessionCount() {
  sessionCount.set(workspace.plugins.api.sessions.list("demo").length);
}

function refresh() {
  refreshSessionCount();
  audit.set(
    workspace.plugins.api
      .audit.recent("demo")
      .map((event) =>
        [
          event.kind,
          event.source ?? "-",
          event.actor ?? "-",
          event.decision ?? "-",
          event.command ?? "-",
          event.ruleId ?? "-",
          event.rulePattern ?? "-",
        ].join("|"),
      )
      .join("\n"),
  );
  rules.set(
    workspace.plugins.api
      .trust.rules("demo")
      .map((rule) => `${rule.pattern}|${rule.scope}|${rule.origin}`)
      .join("\n"),
  );
  blockCount.set(workspace.plugins.api.blocks.recent("demo", "s1", 5).length);
}

function PluginExecFixture() {
  const compact = computed(() => horizontalSizeClass() === "compact");
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-row">
        <View class="w-[160px] shrink-0 flex-col gap-1 border-r border-sep bg-elevated p-2">
          <Button
            label="exec"
            size="sm"
            testID="fixture-plugin-exec"
            onPress={() => {
              outcome.set(
                workspace.plugins.api.terminals.exec(
                  "demo",
                  "s1",
                  "echo PLUGIN_RUN",
                  "from plugin",
                ),
              );
            }}
          />
          <Button
            label="rule"
            size="sm"
            testID="fixture-plugin-rule"
            onPress={() => {
              workspace.addTrustRule("echo PLUGIN_RUN", "global", "manual");
            }}
          />
          <Button
            label="rerun"
            size="sm"
            testID="fixture-plugin-rerun"
            onPress={() => {
              const blocks = workspace.plugins.api.blocks.recent("demo", "s1", 5);
              const last = blocks[blocks.length - 1];
              outcome.set(
                last === undefined
                  ? "no-block"
                  : workspace.plugins.api.blocks.rerun("demo", "s1", last.id),
              );
            }}
          />
          <Button
            label="request rule"
            size="sm"
            testID="fixture-plugin-request-rule"
            onPress={() => {
              ruleOutcome.set(
                workspace.plugins.api.trust.requestRule("demo", "echo PLUGIN_RUN"),
              );
            }}
          />
          <Button
            label="request wide"
            size="sm"
            testID="fixture-plugin-request-wide"
            onPress={() => {
              ruleOutcome.set(
                workspace.plugins.api.trust.requestRule("demo", "^.*$"),
              );
            }}
          />
          <Button
            label="request terminal"
            size="sm"
            testID="fixture-plugin-request-terminal"
            onPress={() => {
              ruleOutcome.set(
                workspace.plugins.api.trust.requestRule(
                  "demo",
                  "echo TERM",
                  "terminal",
                ),
              );
            }}
          />
          <Button
            label="request remove"
            size="sm"
            testID="fixture-plugin-request-remove"
            onPress={() => {
              const first = workspace.trustRules()[0];
              ruleOutcome.set(
                first === undefined
                  ? "no-rule"
                  : workspace.plugins.api.trust.requestRuleRemoval(
                      "demo",
                      first.id,
                    ),
              );
            }}
          />
          <Button
            label="write"
            size="sm"
            testID="fixture-plugin-write"
            onPress={() => {
              writeOutcome.set(
                workspace.plugins.api.terminals.write(
                  "demo",
                  "s1",
                  "echo PLUGIN_WRITE\r",
                  "run from plugin",
                ),
              );
            }}
          />
          <Button
            label="write text"
            size="sm"
            testID="fixture-plugin-write-text"
            onPress={() => {
              writeOutcome.set(
                workspace.plugins.api.terminals.write(
                  "demo",
                  "s1",
                  "echo PLUGIN_TEXT",
                ),
              );
            }}
          />
          <Button
            label="write lines"
            size="sm"
            testID="fixture-plugin-write-lines"
            onPress={() => {
              writeOutcome.set(
                workspace.plugins.api.terminals.write(
                  "demo",
                  "s1",
                  "first line\nsecond line",
                ),
              );
            }}
          />
          <Button
            label="write long"
            size="sm"
            testID="fixture-plugin-write-long"
            onPress={() => {
              writeOutcome.set(
                workspace.plugins.api.terminals.write(
                  "demo",
                  "s1",
                  `echo ${"a".repeat(140)}\rTAIL`,
                  "long payload",
                ),
              );
            }}
          />
          <Button
            label="delete block"
            size="sm"
            testID="fixture-block-delete"
            onPress={() => {
              const blocks = workspace.plugins.api.blocks.recent("demo", "s1", 5);
              const target = [...blocks]
                .reverse()
                .find((block) => block.state === "done" && block.command.length > 0);
              blockDeleteOutcome.set(
                target === undefined
                  ? "no-block"
                  : workspace.plugins.api.blocks.delete(
                      "demo",
                      "s1",
                      target.id,
                      "from plugin",
                    ),
              );
            }}
          />
          <Button
            label="explain block"
            size="sm"
            testID="fixture-ai-explain"
            onPress={() => {
              const blocks = workspace.plugins.api.blocks.recent("demo", "s1", 5);
              const target = [...blocks]
                .reverse()
                .find((block) => block.state === "done" && block.command.length > 0);
              aiOutcome.set(
                target === undefined
                  ? "no-block"
                  : workspace.plugins.api.ai.explain(
                      "demo",
                      "s1",
                      target.id,
                      "from plugin",
                    ),
              );
            }}
          />
          <Button
            label="remove block"
            size="sm"
            testID="fixture-block-remove"
            onPress={() => {
              const blocks = workspace.plugins.api.blocks.recent("demo", "s1", 5);
              const target = [...blocks]
                .reverse()
                .find((block) => block.state === "done" && block.command.length > 0);
              if (target !== undefined) {
                workspace.deleteBlock(workspace.focusedPanel(), target.id);
              }
            }}
          />
          <Button
            label="back"
            size="sm"
            testID="fixture-back"
            onPress={() => {
              workspace.handleBack();
            }}
          />
          <Button
            label="stop session"
            size="sm"
            testID="fixture-stop-session"
            onPress={() => {
              workspace
                .sessionFor(workspace.focusedPanel())
                ?.status.set("exited");
            }}
          />
          <Button
            label="refresh"
            size="sm"
            testID="fixture-audit-refresh"
            onPress={refresh}
          />
          <Text testID="fixture-outcome">{outcome()}</Text>
          <Text testID="fixture-rule-outcome">{ruleOutcome()}</Text>
          <Text testID="fixture-write-outcome">{writeOutcome()}</Text>
          <Text testID="fixture-block-delete-outcome">{blockDeleteOutcome()}</Text>
          <Text testID="fixture-block-count">{`blocks:${blockCount()}`}</Text>
          <Text testID="fixture-rules">{rules()}</Text>
          <Text testID="fixture-audit">{audit()}</Text>
        </View>
        <If when={!compact()}>
          <View class="w-[150px] shrink-0 flex-col gap-1 border-r border-sep bg-elevated p-2">
            <Button
              label="create session"
              size="sm"
              testID="fixture-session-create"
              onPress={() => {
                const created = workspace.plugins.api.sessions.create("demo");
                sessionOutcome.set(created === null ? "null" : `created:${created}`);
                refreshSessionCount();
              }}
            />
            <Button
              label="close session"
              size="sm"
              testID="fixture-session-close"
              onPress={() => {
                sessionOutcome.set(
                  workspace.plugins.api.sessions.close("demo", "s1", "from plugin"),
                );
                refreshSessionCount();
              }}
            />
          <Button
            label="ai off"
            size="sm"
            testID="fixture-ai-off"
            onPress={() => {
              config.update((current) => ({
                ...current,
                ai: { ...current.ai, explain: false },
              }));
            }}
          />
            <Text testID="fixture-session-outcome">{sessionOutcome()}</Text>
            <Text testID="fixture-session-count">{`sessions:${sessionCount()}`}</Text>
            <Text testID="fixture-ai-outcome">{aiOutcome()}</Text>
          </View>
        </If>
        <TerminalScreen workspace={workspace} config={config} />
      </View>
    </Window>
  );
}

mount(() => <PluginExecFixture />);
