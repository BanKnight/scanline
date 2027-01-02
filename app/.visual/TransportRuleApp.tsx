import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AppConfig,
} from "../settings/config";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { TerminalWorkspace } from "../terminal/workspace";
import type { VaultPersistence } from "../vault/store";

// Screenshot fixture for the extension tunnel rule request overlay (M4
// feature 29). Uses a deterministic in-memory vault and asks the host through
// the public authorized `transports.requestRule` API; the request stays
// pending for capture (nothing is approved and no real vault is touched).
const config = signal<AppConfig>({
  ...DEFAULT_CONFIG,
  ai: { ...DEFAULT_AI_CONFIG },
});
const seed = {
  version: 1,
  hosts: [
    {
      id: "h-tunnel",
      name: "bastion",
      group: "Production",
      protocol: "ssh",
      address: "203.0.113.20",
      port: 2222,
      username: "deploy",
      auth: "password",
      keyId: "",
      identityId: "",
      services: ["terminal", "tunnel"],
      lastConnectedAt: null,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ],
  keys: [],
  identities: [],
  knownHosts: [],
  agentKeys: [],
  tunnelRules: [
    {
      id: "r-local",
      hostId: "h-tunnel",
      name: "web-local",
      kind: "local",
      bindHost: "localhost",
      bindPort: 8080,
      targetHost: "web",
      targetPort: 80,
      paused: false,
      createdAt: 100,
      updatedAt: 100,
    },
  ],
};
const files = new Map<string, string>([["vault.json", JSON.stringify(seed)]]);
const memory: VaultPersistence = {
  read: async (name) => files.get(name) ?? null,
  write: async (name, content) => {
    files.set(name, content);
    return null;
  },
};
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
});
workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
workspace.plugins.authorization.allow(
  "demo",
  "transports.write",
  "host:h-tunnel",
);

let requested = false;
const ruleTimer = setInterval(() => {
  if (requested || !workspace.vault.ready()) return;
  const session = workspace.sessionFor("terminal");
  if (session === undefined) return;
  void session.text("terminal").then((text) => {
    const ready =
      /^scanline\$\s*$/m.test(text) && !text.includes("PROMPT_COMMAND");
    if (!ready) return;
    requested = true;
    const outcome = workspace.plugins.api.transports.requestRule(
      "demo",
      "h-tunnel",
      {
        name: "docs-preview",
        kind: "local",
        bindHost: "localhost",
        bindPort: "9001",
        targetHost: "web",
        targetPort: "80",
      },
      "Open a local preview for the docs site",
    );
    if (outcome === "pending") clearInterval(ruleTimer);
    else requested = false;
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
