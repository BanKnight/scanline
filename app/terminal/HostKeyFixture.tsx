import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { VaultPersistence } from "../vault/store";
import { Button } from "../ui/Button";
import { HostKeyOverlay } from "./HostKeyOverlay";
import { TerminalWorkspace } from "./workspace";

const STORED_FINGERPRINT = `SHA256:${"A".repeat(43)}`;
const NEW_FINGERPRINT = `SHA256:${"B".repeat(43)}`;
const OTHER_FINGERPRINT = `SHA256:${"C".repeat(43)}`;

const seed = {
  version: 1,
  hosts: [
    {
      id: "h1",
      name: "web-prod-01",
      group: "Production",
      protocol: "ssh",
      address: "203.0.113.10",
      port: 2222,
      username: "deploy",
      auth: "password",
      keyId: "",
      identityId: "",
      services: ["terminal"],
      lastConnectedAt: null,
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: "h2",
      name: "fresh-host",
      group: "",
      protocol: "ssh",
      address: "198.51.100.20",
      port: 22,
      username: "deploy",
      auth: "password",
      keyId: "",
      identityId: "",
      services: ["terminal"],
      lastConnectedAt: null,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ],
  keys: [],
  identities: [],
  knownHosts: [
    {
      address: "203.0.113.10",
      port: 2222,
      algorithm: "ssh-ed25519",
      fingerprint: STORED_FINGERPRINT,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
  ],
  agentKeys: [],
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
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const outcome = signal("idle");

async function check(
  hostId: string,
  fingerprint: string,
  algorithm = "ssh-ed25519",
) {
  outcome.set("pending");
  const result = await workspace.verifyHostKey(hostId, {
    algorithm,
    fingerprint,
  });
  outcome.set(result);
}

function HostKeyFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row flex-wrap gap-1 p-1">
          <Button
            label="match"
            size="sm"
            testID="fixture-match"
            onPress={() => {
              void check("h1", STORED_FINGERPRINT);
            }}
          />
          <Button
            label="changed"
            size="sm"
            testID="fixture-changed"
            onPress={() => {
              void check("h1", NEW_FINGERPRINT);
            }}
          />
          <Button
            label="new"
            size="sm"
            testID="fixture-new"
            onPress={() => {
              void check("h2", OTHER_FINGERPRINT);
            }}
          />
          <Button
            label="invalid"
            size="sm"
            testID="fixture-invalid"
            onPress={() => {
              void check("h2", "MD5:not-a-sha256");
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
        </View>
        <Text testID="fixture-outcome" class="h-4 text-(length:--text-micro)">
          {outcome()}
        </Text>
        <Text testID="fixture-audit" class="h-4 text-(length:--text-micro)">
          {JSON.stringify(
            workspace.auditEvents().map((event) => ({
              kind: event.kind,
              host: event.host,
              hostPort: event.hostPort,
              hostKeyDecision: event.hostKeyDecision,
              fingerprint: event.fingerprint,
              previousFingerprint: event.previousFingerprint,
            })),
          )}
        </Text>
        <Text testID="fixture-known" class="h-4 text-(length:--text-micro)">
          {JSON.stringify(
            workspace.vault.data().knownHosts.map((entry) => ({
              address: entry.address,
              port: entry.port,
              fingerprint: entry.fingerprint,
              previousFingerprint: entry.previousFingerprint,
            })),
          )}
        </Text>
        <View class="flex-1 min-h-0">
          {/* Global overlay mount mirrors TerminalScreen. */}
          <If when={workspace.hostKeyRequest() !== null}>
            <HostKeyOverlay workspace={workspace} />
          </If>
        </View>
      </View>
    </Window>
  );
}

mount(() => <HostKeyFixture />);
