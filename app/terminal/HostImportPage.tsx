import {
  computed,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { t } from "nsh/i18n";
import { hostErrorKey } from "./errors";

import { formatHostAddress } from "../vault/model";
import {
  buildImportPreview,
  pendingConflicts,
  resolveImport,
  selectedHostCount,
  selectedKeyCount,
  type ImportConflictChoice,
  type ImportHostItem,
  type ImportPreview,
  type OtherSourcesScan,
} from "../vault/sshImport";
import { shortFingerprint } from "../vault/sshKey";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import { Segmented } from "../ui/Segmented";
import { Switch } from "../ui/Switch";
import {
  HostsCard,
  HostsChip,
  HostsPushHeader,
  HostsSectionLabel,
  type HostsPushProps,
} from "./HostsShared";

const OTHER_SOURCES = [
  { id: "putty", labelKey: "hosts.sourcePutty" },
  { id: "mobaxterm", labelKey: "hosts.sourceMobaxterm" },
  { id: "securecrt", labelKey: "hosts.sourceSecurecrt" },
] as const;

/**
 * Host import preview push page (design spec §6.2, `host-import.html`):
 * scans `~/.ssh` (config, known_hosts, private keys) into three-state rows
 * (new / conflict / skipped). Conflicts must be resolved per row before the
 * atomic import can run; private keys are copied into the vault encrypted.
 */
export function HostImportPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const preview = signal<ImportPreview | null>(null);
  const loading = signal(true);
  const scanError = signal("");
  const importing = signal(false);
  const importError = signal("");

  const load = () => {
    loading.set(true);
    scanError.set("");
    void Promise.all([
      workspace.sshSource.scan(),
      workspace.sshSource.scanOther?.() ??
        Promise.resolve<OtherSourcesScan>({
          supported: false,
          sources: [],
        }),
    ])
      .then(([scan, other]) =>
        buildImportPreview(
          scan,
          workspace.sshSource,
          workspace.vault.data(),
          other,
        ),
      )
      .then((result) => {
        preview.set(result);
        loading.set(false);
      })
      .catch(() => {
        loading.set(false);
        scanError.set(t("hosts.importScanFailed"));
      });
  };
  void load();

  const data = computed(() => workspace.vault.data());
  const hostItems = computed<ImportHostItem[]>(() => preview()?.hosts ?? []);
  const keyItems = computed(() => preview()?.keys ?? []);
  const keyErrorItems = computed(() => preview()?.keyErrors ?? []);
  const knownHostItems = computed(() => preview()?.knownHosts ?? []);
  const sshAvailable = computed(() => preview()?.available === true);
  const sshSupported = computed(() => preview()?.supported !== false);
  const pending = computed(() => {
    const current = preview();
    return current === null ? 0 : pendingConflicts(current);
  });
  const selectedHosts = computed(() => {
    const current = preview();
    return current === null ? 0 : selectedHostCount(current);
  });
  const selectedKeys = computed(() => {
    const current = preview();
    return current === null ? 0 : selectedKeyCount(current);
  });
  const newHosts = computed(
    () => preview()?.hosts.filter((host) => !host.conflict).length ?? 0,
  );
  const conflictHosts = computed(
    () => preview()?.hosts.filter((host) => host.conflict).length ?? 0,
  );
  const canImport = computed(() => {
    const current = preview();
    if (current === null) return false;
    return (
      pending() === 0 &&
      (selectedHosts() > 0 ||
        selectedKeys() > 0 ||
        current.knownHosts.length > 0)
    );
  });
  const ctaLabel = computed(() =>
    t("hosts.importCta", {
      hosts: selectedHosts(),
      keys: selectedKeys(),
    }),
  );
  const scanKeyCount = computed(() => {
    const current = preview();
    if (current === null) return 0;
    return current.keys.length;
  });
  const sshHostCount = computed(
    () => hostItems().filter((host) => host.source === "ssh").length,
  );
  const otherSummary = (id: "putty" | "mobaxterm" | "securecrt") => {
    const current = preview();
    return current?.otherSources.find((item) => item.id === id);
  };

  const updateHost = (id: string, patch: Partial<ImportHostItem>) => {
    preview.update((current) =>
      current === null
        ? current
        : {
            ...current,
            hosts: current.hosts.map((host) =>
              host.id === id ? { ...host, ...patch } : host,
            ),
          },
    );
  };

  const toggleKey = (fileName: string, checked: boolean) => {
    preview.update((current) =>
      current === null
        ? current
        : {
            ...current,
            keys: current.keys.map((key) =>
              key.fileName === fileName ? { ...key, skipped: !checked } : key,
            ),
          },
    );
  };

  const confirmImport = () => {
    const current = preview();
    if (current === null || importing() || !canImport()) return;
    const input = resolveImport(current, data());
    if (input === null) return;
    importError.set("");
    importing.set(true);
    void workspace.vault.applyImport(input).then((result) => {
      importing.set(false);
      if (result.ok) {
        workspace.closeHostImport();
        return;
      }
      importError.set(t(hostErrorKey(result.error)));
    });
  };

  const conflictName = (hostId: string): string =>
    data().hosts.find((host) => host.id === hostId)?.name ?? "";

  return (
    <View class="min-h-0 flex-1 flex-col" testID="host-import-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.back")}
          title={t("hosts.importTitle")}
          testID="host-import"
          onBack={() => workspace.closeHostImport()}
        >
          <Button
            label={t("hosts.importRescan")}
            variant="ghost"
            size="sm"
            compactTouch
            disabled={loading() || importing()}
            testID="host-import-rescan"
            onPress={load}
          />
        </HostsPushHeader>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="host-import-scroll"
      >
        <View class="flex-row items-center gap-2">
          <Icon name="import" size={14} tone="ink-3" />
          <Text
            class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3"
            testID="host-import-note"
          >
            {t("hosts.importNote")}
          </Text>
          <If when={mobile}>
            <Button
              label={t("hosts.importRescan")}
              variant="ghost"
              size="sm"
              compactTouch
              disabled={loading() || importing()}
              testID="host-import-rescan-mobile"
              onPress={load}
            />
          </If>
        </View>

        <HostsSectionLabel label={t("hosts.sourceSection")} />
        <HostsCard testID="host-import-sources">
          <View class="flex-row items-center gap-2.5 border-b border-sep-row px-3 py-2.5">
            <Icon name="folder" size={16} tone="ink-3" />
            <View class="min-w-0 flex-1 flex-col gap-0.5">
              <Text class="text-(length:--text-caption) font-semibold text-ink-1">
                {t("hosts.sourceSsh")}
              </Text>
              <Text
                class="text-(length:--text-micro) text-ink-3"
                testID="host-import-source-summary"
              >
                {loading()
                  ? t("hosts.importScanning")
                  : sshAvailable()
                    ? t("hosts.sourceSshSummary", {
                        hosts: sshHostCount(),
                        keys: scanKeyCount(),
                        knownHosts: knownHostItems().length,
                      })
                    : sshSupported()
                      ? t("hosts.sourceUnavailable")
                      : t("hosts.sourceUnsupported")}
              </Text>
            </View>
            <HostsChip
              label={
                sshAvailable()
                  ? t("hosts.sourceFound")
                  : t("hosts.sourceUnavailable")
              }
              testID="host-import-source-chip"
            />
          </View>
          <Each of={OTHER_SOURCES} key={(source) => source.id}>
            {(source, index) => (
              <View
                class={`flex-row items-center gap-2.5 px-3 py-2.5 ${
                  index() === OTHER_SOURCES.length - 1
                    ? ""
                    : "border-b border-sep-row"
                }`}
                testID={`host-import-source-${source().id}`}
              >
                <Icon name="server" size={16} tone="ink-3" />
                <View class="min-w-0 flex-1 flex-col gap-0.5">
                  <Text class="text-(length:--text-caption) text-ink-1">
                    {t(source().labelKey)}
                  </Text>
                  <Text
                    class="text-(length:--text-micro) text-ink-3"
                    testID={`host-import-source-${source().id}-summary`}
                  >
                    {(() => {
                      const item = otherSummary(source().id);
                      if (item === undefined || !item.supported) {
                        return t("hosts.sourceUnsupported");
                      }
                      if (item.error !== null) {
                        return t("hosts.sourceReadError");
                      }
                      if (!item.available) return t("hosts.sourceUnavailable");
                      return item.hostCount === 1
                        ? t("hosts.sourceOtherHostsOne")
                        : t("hosts.sourceOtherHosts", {
                            count: item.hostCount,
                          });
                    })()}
                  </Text>
                </View>
                <If
                  when={
                    otherSummary(source().id)?.available === true &&
                    (otherSummary(source().id)?.hostCount ?? 0) > 0
                  }
                >
                  <HostsChip
                    label={t("hosts.sourceFound")}
                    testID={`host-import-source-${source().id}-chip`}
                  />
                </If>
              </View>
            )}
          </Each>
        </HostsCard>

        <If when={scanError()}>
          {(message) => (
            <Text
              class="text-(length:--text-caption) text-danger"
              testID="host-import-scan-error"
            >
              {message()}
            </Text>
          )}
        </If>

        <If when={preview() !== null}>
          <View class="flex-row items-center gap-2">
            <HostsSectionLabel label={t("hosts.previewSection")} />
            <View class="flex-1" />
            <HostsChip
              label={t("hosts.importNewChip", { count: newHosts() })}
              testID="host-import-new-chip"
            />
            <HostsChip
              label={t("hosts.importConflictChip", {
                count: conflictHosts(),
              })}
              tone={conflictHosts() > 0 ? "primary" : "ink"}
              testID="host-import-conflict-chip"
            />
          </View>
          <If when={hostItems().length === 0}>
            <View
              class="flex-col items-center gap-1 rounded-(--r-input) border border-sep bg-card px-3 py-6"
              testID="host-import-hosts-empty"
            >
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("hosts.importHostsEmpty")}
              </Text>
            </View>
          </If>
          <If when={hostItems().length > 0}>
            <HostsCard testID="host-import-hosts">
              <Each of={hostItems()} key={(host) => host.id}>
                {(host, index) => (
                  <View
                    class={`flex-col gap-2 px-3 py-2.5 ${
                      index() === hostItems().length - 1
                        ? ""
                        : "border-b border-sep-row"
                    }`}
                    testID={`host-import-row-${index()}`}
                  >
                    <View class="flex-row items-center gap-2.5">
                      <Switch
                        checked={!host().skipped}
                        accessibilityLabel={t("hosts.importSelectHost", {
                          name: host().name,
                        })}
                        testID={`host-import-include-${index()}`}
                        onChange={(checked) =>
                          updateHost(host().id, { skipped: !checked })
                        }
                      />
                      <View class="min-w-0 flex-1 flex-col gap-0.5">
                        <Text
                          class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
                          testID={`host-import-name-${index()}`}
                        >
                          {host().name}
                        </Text>
                        <Text
                          class="truncate font-mono text-(length:--text-caption) text-ink-3"
                          style={{ minWidth: 0 }}
                          testID={`host-import-address-${index()}`}
                        >
                          {formatHostAddress(host().address, host().port)}
                          {host().username.length > 0
                            ? ` · ${host().username}`
                            : ""}
                        </Text>
                      </View>
                      <If when={host().conflict}>
                        <HostsChip
                          label={
                            host().skipped
                              ? t("hosts.importSkippedChip")
                              : t("hosts.importConflictChipShort")
                          }
                          tone={host().skipped ? "ink" : "primary"}
                          testID={`host-import-conflict-${index()}`}
                        />
                      </If>
                    </View>
                    <If when={host().conflict && !host().skipped}>
                      <View class="flex-col gap-1.5 pl-[44px]">
                        <Text class="text-(length:--text-micro) text-warning">
                          {t("hosts.importConflictTitle", {
                            name: conflictName(host().conflictWith),
                          })}
                        </Text>
                        <Segmented<ImportConflictChoice>
                          value={host().choice}
                          accessibilityLabel={t("hosts.importConflictTitle", {
                            name: conflictName(host().conflictWith),
                          })}
                          testID={`host-import-choice-${index()}`}
                          options={[
                            {
                              value: "keep-both",
                              label: t("hosts.importKeepBoth"),
                              testID: `host-import-keep-both-${index()}`,
                            },
                            {
                              value: "merge-group",
                              label: t("hosts.importMergeGroup"),
                              testID: `host-import-merge-group-${index()}`,
                            },
                          ]}
                          onChange={(value) =>
                            updateHost(host().id, { choice: value })
                          }
                        />
                      </View>
                    </If>
                  </View>
                )}
              </Each>
            </HostsCard>
          </If>

          <If when={keyItems().length > 0 || keyErrorItems().length > 0}>
            <HostsSectionLabel label={t("hosts.importKeysSection")} />
            <HostsCard testID="host-import-keys">
              <Each of={keyItems()} key={(key) => key.fileName}>
                {(key, index) => (
                  <View
                    class={`flex-row items-center gap-2.5 px-3 py-2.5 ${
                      index() === keyItems().length - 1 &&
                      keyErrorItems().length === 0
                        ? ""
                        : "border-b border-sep-row"
                    }`}
                    testID={`host-import-key-${index()}`}
                  >
                    <Icon name="key" size={16} tone="ink-3" />
                    <View class="min-w-0 flex-1 flex-col gap-0.5">
                      <Text class="truncate text-(length:--text-subhead) font-semibold text-ink-1">
                        {key().name}
                      </Text>
                      <Text
                        class="truncate font-mono text-(length:--text-micro) text-ink-3"
                        style={{ minWidth: 0 }}
                      >
                        {key().fileName} · {shortFingerprint(key().fingerprint)}
                      </Text>
                    </View>
                    <If when={key().alreadyPresent}>
                      <HostsChip
                        label={t("hosts.importKeyAlready")}
                        testID={`host-import-key-already-${index}`}
                      />
                    </If>
                    <If when={!key().alreadyPresent}>
                      <Switch
                        checked={!key().skipped}
                        accessibilityLabel={key().name}
                        testID={`host-import-key-include-${index}`}
                        onChange={(checked) =>
                          toggleKey(key().fileName, checked)
                        }
                      />
                    </If>
                  </View>
                )}
              </Each>
              <Each of={keyErrorItems()} key={(error) => error.fileName}>
                {(error) => (
                  <View
                    class="flex-row items-center gap-2 px-3 py-2"
                    testID={`host-import-key-error-${error().fileName}`}
                  >
                    <Icon name="warning" size={14} tone="warning" />
                    <Text class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3">
                      {error().fileName} · {t(keyErrorKey(error().code))}
                    </Text>
                  </View>
                )}
              </Each>
            </HostsCard>
          </If>

          <If when={knownHostItems().length > 0}>
            <Text
              class="px-1 text-(length:--text-micro) text-ink-3"
              testID="host-import-known-hosts"
            >
              {t("hosts.importKnownHosts", {
                count: knownHostItems().length,
              })}
            </Text>
          </If>
          <If
            when={
              sshAvailable() &&
              hostItems().length === 0 &&
              keyItems().length === 0 &&
              keyErrorItems().length === 0 &&
              knownHostItems().length === 0 &&
              (preview()?.otherSources ?? []).every((source) => !source.supported)
            }
          >
            <Text
              class="px-1 text-(length:--text-caption) text-ink-3"
              testID="host-import-empty"
            >
              {t("hosts.importNoSource")}
            </Text>
          </If>
        </If>
      </Scroll>
      <View class="shrink-0 flex-col gap-2 border-t border-sep px-4 py-3">
        <If when={importError()}>
          {(message) => (
            <Text
              class="text-(length:--text-caption) text-danger"
              testID="host-import-error"
            >
              {message()}
            </Text>
          )}
        </If>
        <If when={preview() !== null && pending() > 0}>
          <Text
            class="text-(length:--text-micro) text-warning"
            testID="host-import-pending"
          >
            {t("hosts.importPending", { count: pending() })}
          </Text>
        </If>
        <Button
          label={ctaLabel()}
          variant="primary"
          size="md"
          busy={importing()}
          disabled={!canImport() || importing()}
          testID="host-import-cta"
          onPress={confirmImport}
        />
      </View>
    </View>
  );
}

function keyErrorKey(
  code: "encrypted" | "unsupported" | "invalid",
): "hosts.importErrEncrypted" | "hosts.importErrUnsupported" | "hosts.importErrInvalid" {
  if (code === "encrypted") return "hosts.importErrEncrypted";
  if (code === "unsupported") return "hosts.importErrUnsupported";
  return "hosts.importErrInvalid";
}
