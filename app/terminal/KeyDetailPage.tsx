import {
  computed,
  effect,
  platform,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { t } from "nsh/i18n";
import { hostErrorKey } from "./errors";

import {
  algorithmLabel,
  keyReferences,
  type HostEntry,
  type IdentityEntry,
  type KeyEntry,
} from "../vault/model";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import { TextField } from "../ui/TextField";
import {
  HostsCard,
  HostsChip,
  HostsPushHeader,
  HostsSectionLabel,
  type HostsPushProps,
} from "./HostsShared";

/**
 * Key detail push page (design spec §6.2): full fingerprint, copyable
 * public key, referencing hosts, inline rename, and delete (blocked while a
 * host or identity still references the key). Private key blobs are never
 * displayed.
 */
export function KeyDetailPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const keyId = workspace.keyDetail();
  const initial = workspace.vault.data().keys.find((key) => key.id === keyId);
  const name = signal(initial?.name ?? "");
  const copied = signal(false);
  const renameError = signal("");
  const deleteError = signal("");
  const confirmDelete = signal(false);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  effect(() => {
    return () => {
      if (copiedTimer !== null) clearTimeout(copiedTimer);
    };
  });

  const key = computed<KeyEntry | null>(
    () =>
      workspace.vault.data().keys.find((item) => item.id === keyId) ?? null,
  );
  const refs = computed(() => keyReferences(workspace.vault.data(), keyId));
  const refHosts = computed<HostEntry[]>(() => refs().hosts);
  const refIdentities = computed<IdentityEntry[]>(() => refs().identities);
  const refCount = computed(
    () => refHosts().length + refIdentities().length,
  );
  const refNames = computed(() => {
    const names = [
      ...refHosts().map((host) => host.name),
      ...refIdentities().map((identity) => identity.name),
    ];
    return names.join(", ");
  });
  const title = computed(() =>
    t("hosts.keyDetailTitle", { name: key()?.name ?? "" }),
  );
  const publicKey = computed(() => key()?.publicKey ?? "");
  const fingerprint = computed(() => key()?.fingerprint ?? "");
  const algorithm = computed(() => {
    const current = key();
    return current === null ? "" : algorithmLabel(current.algorithm);
  });
  const encryptionLabel = computed(() => {
    if (platform.os === "web") return t("hosts.webStorage");
    const current = key();
    if (current === null) return "";
    return current.passphraseProtected
      ? t("hosts.keyDetailPassphrase")
      : t("hosts.keyDetailMachineOnly");
  });

  const copyPublic = () => {
    const text = publicKey();
    if (text.length === 0) return;
    workspace.copyText(text);
    copied.set(true);
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedTimer = null;
      copied.set(false);
    }, 1600);
  };

  const saveName = () => {
    renameError.set("");
    void workspace.vault.renameKey(keyId, name()).then((result) => {
      if (!result.ok) renameError.set(t(hostErrorKey(result.error)));
    });
  };

  const remove = () => {
    deleteError.set("");
    void workspace.vault.deleteKey(keyId).then((result) => {
      if (result.ok) {
        workspace.closeKeyDetail();
        return;
      }
      deleteError.set(t(hostErrorKey(result.error)));
    });
  };

  return (
    <View class="min-h-0 flex-1 flex-col" testID="key-detail-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.backKeys")}
          title={title()}
          testID="key-detail"
          onBack={() => workspace.closeKeyDetail()}
        />
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="key-detail-scroll"
      >
        <If when={key() === null}>
          <Text
            class="text-(length:--text-caption) text-danger"
            testID="key-detail-missing"
          >
            {t("hosts.errorNotFound")}
          </Text>
        </If>

        <If when={key() !== null}>
          <HostsSectionLabel label={t("hosts.publicKey")} />
          <HostsCard testID="key-detail-public">
            <View class="flex-row items-center gap-2 border-b border-sep-row px-3 py-2.5">
              <Text class="w-[92px] shrink-0 text-(length:--text-caption) text-ink-3">
                {t("hosts.algorithm")}
              </Text>
              <Text
                class="min-w-0 flex-1 text-(length:--text-caption) text-ink-1"
                testID="key-detail-algorithm"
              >
                {algorithm()}
              </Text>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.fingerprint")}
              </Text>
            </View>
            <View class="flex-col gap-1 border-b border-sep-row px-3 py-2.5">
              <Text
                class="font-mono text-(length:--text-caption) text-ink-1"
                style={{ minWidth: 0 }}
                testID="key-detail-fingerprint"
              >
                {fingerprint()}
              </Text>
            </View>
            <View class="flex-col gap-2 px-3 py-2.5">
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.keyPublicNote")}
              </Text>
              <Text
                class="rounded-(--r-seg) bg-fill-input px-2 py-1.5 font-mono text-(length:--text-micro) text-ink-2"
                style={{ minWidth: 0 }}
                testID="key-detail-public-key"
              >
                {publicKey()}
              </Text>
              <Button
                label={copied() ? t("hosts.copied") : t("hosts.copyPublic")}
                icon="copy"
                variant="secondary"
                size="sm"
                compactTouch={mobile}
                testID="key-detail-copy"
                onPress={copyPublic}
              />
            </View>
            <View class="flex-row items-center gap-2 border-t border-sep-row px-3 py-2">
              <Icon name="shield" size={14} tone="ink-3" />
              <Text
                class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3"
                testID="key-detail-encryption"
              >
                {encryptionLabel()}
              </Text>
            </View>
            <View class="border-t border-sep-row px-3 py-2">
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.keyPrivateNote")}
              </Text>
            </View>
          </HostsCard>

          <HostsSectionLabel label={t("hosts.keyDetailRefs")} />
          <HostsCard testID="key-detail-refs">
            <If when={refCount() === 0}>
              <View class="px-3 py-2.5">
                <Text
                  class="text-(length:--text-caption) text-ink-3"
                  testID="key-detail-no-refs"
                >
                  {t("hosts.keyDetailNoRefs")}
                </Text>
              </View>
            </If>
            <Each of={refHosts()} key={(host) => host.id}>
              {(host, index) => (
                <View
                  role="button"
                  accessibilityLabel={host().name}
                  onPress={() => workspace.openHostEdit(host().id)}
                  testID={`key-ref-host-${host().id}`}
                  class={`min-h-[44px] flex-row items-center gap-2.5 px-3 py-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none ${
                    index() === refHosts().length - 1 &&
                    refIdentities().length === 0
                      ? ""
                      : "border-b border-sep-row"
                  }`}
                >
                  <Icon name="server" size={14} tone="ink-3" />
                  <Text class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-1">
                    {host().name}
                  </Text>
                  <HostsChip label={t("hosts.authKey")} />
                  <Icon name="chevron-right" size={14} tone="ink-3" />
                </View>
              )}
            </Each>
            <Each of={refIdentities()} key={(identity) => identity.id}>
              {(identity, index) => (
                <View
                  class={`min-h-[44px] flex-row items-center gap-2.5 px-3 py-2 ${
                    index() === refIdentities().length - 1
                      ? ""
                      : "border-b border-sep-row"
                  }`}
                  testID={`key-ref-identity-${identity().id}`}
                >
                  <Icon name="key" size={14} tone="ink-3" />
                  <Text class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-1">
                    {identity().name}
                  </Text>
                  <HostsChip label={identity().username} />
                </View>
              )}
            </Each>
          </HostsCard>

          <HostsSectionLabel label={t("hosts.rename")} />
          <HostsCard testID="key-detail-rename">
            <View class="flex-row items-center gap-2 px-3 py-2.5">
              <TextField
                value={name()}
                placeholder={t("hosts.keyNamePlaceholder")}
                accessibilityLabel={t("hosts.keyName")}
                maxLength={64}
                onChange={(value) => name.set(value)}
                testID="key-rename-input"
                class="min-w-0 flex-1"
              />
              <Button
                label={t("hosts.renameSave")}
                variant="secondary"
                size="sm"
                compactTouch={mobile}
                testID="key-rename-save"
                onPress={saveName}
              />
            </View>
            <If when={renameError()}>
              {(message) => (
                <View class="border-t border-sep-row px-3 py-2">
                  <Text
                    class="text-(length:--text-caption) text-danger"
                    testID="key-rename-error"
                  >
                    {message()}
                  </Text>
                </View>
              )}
            </If>
          </HostsCard>

          <HostsSectionLabel label={t("hosts.deleteKey")} />
          <HostsCard testID="key-detail-delete-card">
            <View class="flex-col gap-2 px-3 py-2.5">
              <If when={refCount() > 0}>
                <Text
                  class="text-(length:--text-caption) text-ink-2"
                  testID="key-delete-blocked"
                >
                  {t("hosts.keyInUse", { names: refNames() })}
                </Text>
              </If>
              <If when={!confirmDelete()}>
                <Button
                  label={t("hosts.deleteKey")}
                  icon="close"
                  variant="danger"
                  size="sm"
                  compactTouch={mobile}
                  disabled={refCount() > 0}
                  testID="key-delete"
                  onPress={() => confirmDelete.set(true)}
                />
              </If>
              <If when={confirmDelete() && refCount() === 0}>
                <View class="flex-col gap-2">
                  <Text class="text-(length:--text-caption) text-ink-1">
                    {t("hosts.deleteKeyConfirm")}
                  </Text>
                  <View class="flex-row items-center justify-end gap-2">
                    <Button
                      label={t("hosts.cancel")}
                      variant="ghost"
                      size="sm"
                      testID="key-delete-cancel"
                      onPress={() => confirmDelete.set(false)}
                    />
                    <Button
                      label={t("hosts.confirmDelete")}
                      variant="danger"
                      size="sm"
                      testID="key-delete-confirm"
                      onPress={remove}
                    />
                  </View>
                </View>
              </If>
              <If when={deleteError()}>
                {(message) => (
                  <Text
                    class="text-(length:--text-caption) text-danger"
                    testID="key-delete-error"
                  >
                    {message()}
                  </Text>
                )}
              </If>
            </View>
          </HostsCard>
        </If>
      </Scroll>
    </View>
  );
}
