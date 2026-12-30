import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { Button } from "../ui/Button";
import type { HistoryPersistence } from "./historyStore";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Shared in-memory history store; a "restart" disposes the first workspace
// (flushing its persisted blocks) and mounts a fresh workspace reading them.
const memory: { content: string | null } = { content: null };
const persistence: HistoryPersistence = {
  read: () => memory.content,
  write: (content) => {
    memory.content = content;
  },
};

let first: TerminalWorkspace | null = null;
let second: TerminalWorkspace | null = null;

function FirstScreen() {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: persistence,
  });
  first = workspace;
  return <TerminalScreen workspace={workspace} />;
}

function SecondScreen() {
  return <TerminalScreen workspace={second!} />;
}

function HistoryPersistFixture() {
  const restarted = signal(false);
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row gap-1 p-1">
          <Button
            label="restart"
            size="sm"
            testID="fixture-restart"
            onPress={() => {
              first?.dispose();
              second = new TerminalWorkspace({
                trustPersistence: null,
                historyPersistence: persistence,
              });
              restarted.set(true);
            }}
          />
        </View>
        <If when={!restarted()}>
          <FirstScreen />
        </If>
        <If when={restarted()}>
          <SecondScreen />
        </If>
      </View>
    </Window>
  );
}

mount(() => <HistoryPersistFixture />);
