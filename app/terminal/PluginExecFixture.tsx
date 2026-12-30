import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for extension execution requests: routes
// `terminals.exec` / `blocks.rerun` through the live workspace trust gate.
const config = signal<AppConfig>(DEFAULT_CONFIG);
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
});
const outcome = signal("idle");
const audit = signal("");
const blockCount = signal(0);

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
for (const capability of ["terminals.exec", "blocks.exec", "blocks.read"]) {
  workspace.plugins.authorization.allow("demo", capability, "session:s1");
}
workspace.plugins.authorization.allow("demo", "audit.read");

function refresh() {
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
        ].join("|"),
      )
      .join("\n"),
  );
  blockCount.set(workspace.plugins.api.blocks.recent("demo", "s1", 5).length);
}

function PluginExecFixture() {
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
            label="refresh"
            size="sm"
            testID="fixture-audit-refresh"
            onPress={refresh}
          />
          <Text testID="fixture-outcome">{outcome()}</Text>
          <Text testID="fixture-block-count">{`blocks:${blockCount()}`}</Text>
          <Text testID="fixture-audit">{audit()}</Text>
        </View>
        <TerminalScreen workspace={workspace} config={config} />
      </View>
    </Window>
  );
}

mount(() => <PluginExecFixture />);
