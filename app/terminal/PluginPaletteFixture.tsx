import { effect, mount } from "nsh";
import { Window } from "nsh/desktop";

import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness: a plugin-owned command registered in the kernel and
// surfaced through the command palette.
const workspace = new TerminalWorkspace({ trustPersistence: null });
workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo", trusted: false },
]);
workspace.plugins.kernel.registerCommand("demo", {
  id: "demo-hello",
  title: "Plugin hello\u0007",
  run() {
    workspace.newTab();
  },
});

function PluginPaletteFixture() {
  let lateAdded = false;
  // While the palette is open, a new plugin registers another command: the
  // palette reads the kernel revision and refreshes without closing.
  effect(() => {
    if (!workspace.paletteOpen() || lateAdded) return;
    lateAdded = true;
    const timer = setTimeout(() => {
      workspace.plugins.kernel.syncOwners([
        { id: "core", trusted: true },
        { id: "demo", trusted: false },
        { id: "late", trusted: false },
      ]);
      workspace.plugins.kernel.registerCommand("late", {
        id: "late-hello",
        title: "Late hello",
        run() {},
      });
    }, 0);
    return () => clearTimeout(timer);
  });
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <TerminalScreen workspace={workspace} />
    </Window>
  );
}

mount(() => <PluginPaletteFixture />);
