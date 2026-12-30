import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { Button } from "../ui/Button";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness: plugin status-strip contributions and observe-only
// block events flowing through the plugin kernel into the real status bar.
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
});
const runs = signal(0);
const blockEvent = signal("");
const blocksRead = signal("");

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
workspace.plugins.authorization.allow("demo", "blocks.read");

workspace.plugins.kernel.registerCommand("demo", {
  id: "demo-run",
  run() {
    runs.update((value) => value + 1);
  },
});
const disposeBadge = workspace.plugins.kernel.registerUi("demo", "status.left", {
  id: "demo-badge",
  data: {
    label: "Plugin ready",
    tone: "accent",
    commandId: "demo-run",
    tooltip: "Run the demo plugin command",
  },
});
workspace.plugins.kernel.registerUi("demo", "status.right", {
  id: "demo-version",
  data: { label: "Demo 1.0" },
});
workspace.plugins.kernel.on("demo", "terminal.block", (payload) => {
  const value = payload as {
    session?: unknown;
    block?: { id?: unknown; state?: unknown; exitCode?: unknown };
  };
  blockEvent.set(
    `${String(value.session)}:${String(value.block?.id)}:${String(value.block?.state)}:${String(value.block?.exitCode)}`,
  );
});

function PluginSlotFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row items-center gap-2 p-1">
          <Text testID="fixture-runs">{`runs:${runs()}`}</Text>
          <Text testID="fixture-block-event">{blockEvent()}</Text>
          <Text testID="fixture-blocks">{blocksRead()}</Text>
          <Button
            label="read blocks"
            size="sm"
            testID="fixture-read-blocks"
            onPress={() => {
              const session = workspace.activeSession();
              if (session === null) return;
              try {
                const blocks = workspace.plugins.api.blocks.recent(
                  "demo",
                  session.id,
                  5,
                );
                const last = blocks[blocks.length - 1];
                blocksRead.set(
                  `${blocks.length}:${last?.id ?? ""}:${last?.command ?? ""}:${(last?.output ?? "").trim()}`,
                );
              } catch (error) {
                blocksRead.set(`error:${String(error)}`);
              }
            }}
          />
          <Button
            label="remove badge"
            size="sm"
            testID="fixture-remove-badge"
            onPress={() => disposeBadge()}
          />
        </View>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <PluginSlotFixture />);
