import { computed, Scroll, signal, Text, View } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { hostErrorKey } from "./errors";

import type { LiveAgentKey } from "../vault/agentKeys";
import { shortFingerprint } from "../vault/sshKey";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import {
  HostsCard,
  HostsChip,
  HostsPushHeader,
  HostsSectionLabel,
  type HostsPushProps,
} from "./HostsShared";

function scanErrorKey(message: string): TranslationKey {
  if (
    message.includes("ssh agent: unavailable") ||
    message.includes("SSH is not available")
  ) {
    return "hosts.connectAgentUnavailable";
  }
  if (message.includes("ssh agent: timed out")) {
    return "hosts.agentKeysTimedOut";
  }
  return "hosts.connectAgentFailed";
}

/**
 * ssh-agent key reference push page (design spec §6.2,
 * `sessions-hosts-keys.html`): scans the public identities the local agent
 * offers and registers only their label and fingerprint in the vault. The
 * private keys never leave the agent; signing stays in the agent process.
 */
export function AgentKeysPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const loading = signal(true);
  const scanError = signal("");
  const keys = signal<LiveAgentKey[]>([]);
  const busy = signal(false);
  const actionError = signal("");

  const data = computed(() => workspace.vault.data());
  const referenced = computed(() => data().agentKeys);
  const liveKeys = computed(() =>
    keys().map((key) => ({
      ...key,
      referenced: data().agentKeys.some(
        (entry) => entry.fingerprint === key.fingerprint,
      ),
    })),
  );
  const unreferencedCount = computed(
    () => liveKeys().filter((key) => !key.referenced).length,
  );
  const hostReturn = computed(() => {
    const saved = workspace.keyLibraryReturn();
    return saved !== null && saved.target === "agents";
  });

  const load = () => {
    loading.set(true);
    scanError.set("");
    void workspace.agentKeySource
      .scan()
      .then((result) => {
        loading.set(false);
        if (!result.ok) {
          keys.set([]);
          scanError.set(t(scanErrorKey(result.error)));
          return;
        }
        keys.set(result.keys);
      })
      .catch(() => {
        loading.set(false);
        keys.set([]);
        scanError.set(t("hosts.connectAgentFailed"));
      });
  };
  void load();

  const reference = (key: LiveAgentKey) => {
    if (busy()) return;
    actionError.set("");
    busy.set(true);
    void workspace.vault
      .addAgentKey({ label: key.label, fingerprint: key.fingerprint })
      .then((result) => {
        busy.set(false);
        if (!result.ok) actionError.set(t(hostErrorKey(result.error)));
      });
  };

  const referenceAll = () => {
    if (busy()) return;
    const pending = liveKeys().filter((key) => !key.referenced);
    if (pending.length === 0) return;
    actionError.set("");
    busy.set(true);
    void (async () => {
      for (const key of pending) {
        const result = await workspace.vault.addAgentKey({
          label: key.label,
          fingerprint: key.fingerprint,
        });
        if (!result.ok) {
          actionError.set(t(hostErrorKey(result.error)));
          break;
        }
      }
      busy.set(false);
    })();
  };

  const remove = (id: string) => {
    if (busy()) return;
    actionError.set("");
    busy.set(true);
    void workspace.vault.removeAgentKey(id).then((result) => {
      busy.set(false);
      if (!result.ok) actionError.set(t(hostErrorKey(result.error)));
    });
  };

  return (
    <View class="min-h-0 flex-1 flex-col" testID="agent-keys-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.backKeys")}
          title={t("hosts.agentKeysTitle")}
          testID="agent-keys"
          onBack={() =>
            hostReturn()
              ? workspace.returnToHostEdit()
              : workspace.closeAgentKeys()
          }
        >
          <Button
            label={t("hosts.agentKeysRescan")}
            variant="ghost"
            size="sm"
            compactTouch
            disabled={loading() || busy()}
            testID="agent-keys-rescan"
            onPress={load}
          />
        </HostsPushHeader>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="agent-keys-scroll"
      >
        <If when={hostReturn()}>
          <View
            class="flex-row items-center gap-2 rounded-(--r-input) border border-primary/40 bg-tint px-3 py-2"
            testID="agent-keys-return-banner"
          >
            <Icon name="key" size={14} tone="primary" />
            <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2">
              {t("hosts.agentAuthReturnNote")}
            </Text>
            <Button
              label={t("hosts.agentAuthReturn")}
              variant="secondary"
              size="sm"
              compactTouch={mobile}
              testID="agent-keys-return-host"
              onPress={() => workspace.returnToHostEdit()}
            />
          </View>
        </If>
        <HostsCard testID="agent-keys-note-card">
          <View class="flex-row items-start gap-2.5 px-3 py-2.5">
            <Icon name="shield" size={16} tone="ink-3" />
            <Text
              class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2"
              testID="agent-keys-note"
            >
              {t("hosts.agentKeysNote")}
            </Text>
          </View>
        </HostsCard>

        <View class="flex-row items-center gap-2">
          <HostsSectionLabel
            label={t("hosts.agentKeysLive")}
            testID="agent-keys-live-label"
          />
          <View class="flex-1" />
          <If when={mobile}>
            <Button
              label={t("hosts.agentKeysRescan")}
              variant="ghost"
              size="sm"
              compactTouch
              disabled={loading() || busy()}
              testID="agent-keys-rescan-mobile"
              onPress={load}
            />
          </If>
          <Button
            label={t("hosts.agentKeysReferenceAll")}
            variant="secondary"
            size="sm"
            compactTouch={mobile}
            disabled={loading() || busy() || unreferencedCount() === 0}
            testID="agent-keys-reference-all"
            onPress={referenceAll}
          />
        </View>
        <HostsCard testID="agent-keys-live-card">
          <If when={loading()}>
            <View
              class="flex-row items-center gap-2.5 px-3 py-3"
              testID="agent-keys-loading"
            >
              <Icon name="sync" size={16} tone="ink-3" />
              <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-3">
                {t("hosts.agentKeysScanning")}
              </Text>
            </View>
          </If>
          <If when={!loading() && scanError().length > 0}>
            <View
              class="flex-col items-start gap-2 px-3 py-3"
              testID="agent-keys-error"
            >
              <Text class="text-(length:--text-caption) text-danger">
                {scanError()}
              </Text>
              <Button
                label={t("hosts.agentKeysRescan")}
                variant="secondary"
                size="sm"
                compactTouch={mobile}
                disabled={loading() || busy()}
                testID="agent-keys-retry"
                onPress={load}
              />
            </View>
          </If>
          <If
            when={
              !loading() && scanError().length === 0 && liveKeys().length === 0
            }
          >
            <View
              class="flex-row items-center gap-2.5 px-3 py-3"
              testID="agent-keys-empty"
            >
              <Icon name="key" size={16} tone="ink-3" />
              <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-3">
                {t("hosts.agentKeysEmpty")}
              </Text>
            </View>
          </If>
          <If
            when={
              !loading() && scanError().length === 0 && liveKeys().length > 0
            }
          >
            <Each
              of={liveKeys()}
              key={(key) => `${key.fingerprint}-${key.label}`}
            >
              {(key, index) => (
                <View
                  class={`flex-row items-center gap-2.5 px-3 py-2.5 ${
                    index() === liveKeys().length - 1
                      ? ""
                      : "border-b border-sep-row"
                  }`}
                  testID={`agent-key-row-${index()}`}
                >
                  <Icon name="key" size={16} tone="ink-3" />
                  <View class="min-w-0 flex-1 flex-col gap-0.5">
                    <Text
                      class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
                      testID={`agent-key-label-${index()}`}
                    >
                      {key().label}
                    </Text>
                    <Text
                      class="truncate font-mono text-(length:--text-micro) text-ink-3"
                      style={{ minWidth: 0 }}
                      testID={`agent-key-meta-${index()}`}
                    >
                      {`${key().algorithm} · ${shortFingerprint(key().fingerprint)}`}
                    </Text>
                  </View>
                  <If when={key().referenced}>
                    <HostsChip
                      label={t("hosts.agentKeyReferenced")}
                      testID={`agent-key-referenced-${index()}`}
                    />
                  </If>
                  <If when={!key().referenced}>
                    <Button
                      label={t("hosts.agentKeyReference")}
                      variant="secondary"
                      size="sm"
                      compactTouch={mobile}
                      disabled={busy()}
                      testID={`agent-key-reference-${index()}`}
                      onPress={() => reference(key())}
                    />
                  </If>
                </View>
              )}
            </Each>
          </If>
        </HostsCard>

        <If when={actionError().length > 0}>
          <Text
            class="text-(length:--text-caption) text-danger"
            testID="agent-keys-action-error"
          >
            {actionError()}
          </Text>
        </If>

        <HostsSectionLabel
          label={t("hosts.agentKeysReferenced")}
          testID="agent-keys-referenced-label"
        />
        <If when={referenced().length === 0}>
          <Text
            class="px-1 text-(length:--text-caption) text-ink-3"
            testID="agent-keys-referenced-empty"
          >
            {t("hosts.agentKeysReferencedEmpty")}
          </Text>
        </If>
        <If when={referenced().length > 0}>
          <HostsCard testID="agent-keys-referenced-card">
            <Each of={referenced()} key={(key) => key.id}>
              {(key, index) => (
                <View
                  class={`flex-row items-center gap-2.5 px-3 py-2.5 ${
                    index() === referenced().length - 1
                      ? ""
                      : "border-b border-sep-row"
                  }`}
                  testID={`agent-ref-row-${index()}`}
                >
                  <Icon name="server" size={16} tone="ink-3" />
                  <View class="min-w-0 flex-1 flex-col gap-0.5">
                    <Text
                      class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
                      testID={`agent-ref-label-${index()}`}
                    >
                      {key().label}
                    </Text>
                    <Text
                      class="truncate font-mono text-(length:--text-micro) text-ink-3"
                      style={{ minWidth: 0 }}
                      testID={`agent-ref-meta-${index()}`}
                    >
                      {shortFingerprint(key().fingerprint)}
                    </Text>
                  </View>
                  <Button
                    label={t("hosts.agentKeyRemove")}
                    variant="ghost"
                    size="sm"
                    compactTouch={mobile}
                    disabled={busy()}
                    testID={`agent-ref-remove-${index()}`}
                    onPress={() => remove(key().id)}
                  />
                </View>
              )}
            </Each>
          </HostsCard>
        </If>
      </Scroll>
    </View>
  );
}
