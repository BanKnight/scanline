import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AppConfig,
} from "../settings/config";
import { TerminalScreen } from "../terminal/TerminalScreen";

// Screenshot fixture for the command palette fuzzy-search shot. Same config as
// M3App.tsx except the shell is `/bin/sh` (dash) instead of bash: bash would
// load Scanline's OSC 133 integration rc, which records a startup block whose
// prompt carries the builder's local user/host. With dash's `-l` (no
// integration rc) the only captured block is the deterministic fake one the
// test sends, so the committed screenshot never leaks host details.
const config = signal<AppConfig>({
  ...DEFAULT_CONFIG,
  shell: "/bin/sh",
  ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "llama3.2" },
  snippets: [
    {
      id: "greet",
      name: "Greet",
      command: "echo hello {{name}}",
      defaults: { name: "world" },
    },
    {
      id: "logs",
      name: "Tail app logs",
      command: "tail -n {{lines}} app.log",
      defaults: { lines: "100" },
    },
    {
      id: "show",
      name: "Show files",
      command: "ls -la",
      defaults: {},
    },
  ],
});

mount(() => (
  <Window
    id="main"
    title="Scanline"
    defaultSize={{ width: 1240, height: 710 }}
    titleBar={{ style: "hidden", height: 36 }}
  >
    <TerminalScreen config={config} />
  </Window>
));
