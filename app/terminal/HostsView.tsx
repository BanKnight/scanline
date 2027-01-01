import { Button as BaseButton } from "nsh/base";
import {
  computed,
  effect,
  keymap,
  platform,
  Scroll,
  signal,
  Text,
  View,
  type Accessor,
} from "nsh";
import { t } from "nsh/i18n";

import {
  algorithmLabel,
  filterIdentities,
  filterKeys,
  formatDate,
  groupHosts,
  hostPrimaryIcon,
  hostServiceLabels,
  identityReferences,
  keyReferenceCount,
  type HostEntry,
  type HostGroup,
  type IdentityEntry,
  type KeyEntry,
} from "../vault/model";
import { shortFingerprint } from "../vault/sshKey";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { isMobilePlatform } from "../ui/platform";
import { Segmented } from "../ui/Segmented";
import { TextField } from "../ui/TextField";
import { AgentKeysPage } from "./AgentKeysPage";
import { HostEditPage } from "./HostEditPage";
import { HostImportPage } from "./HostImportPage";
import { IdentityPage } from "./IdentityPage";
import { ImportKeyPage } from "./ImportKeyPage";
import { KeyDetailPage } from "./KeyDetailPage";
import { KeygenPage } from "./KeygenPage";
import {
  hostAddressLabel,
  hostChipKey,
  HostsCard,
  HostsChip,
  HostsSectionLabel,
  lastConnectedLabel,
} from "./HostsShared";
import type { HostsTab, TerminalWorkspace } from "./workspace";

export interface HostsViewProps {
  workspace: TerminalWorkspace;
}

/**
 * Host/key library (design spec §6.2, `sessions-hosts.html` /
 * `sessions-hosts-keys.html`): a local encrypted vault for connection
 * addresses and SSH keys. The host and key scopes share one tab segment,
 * search field and "＋" menu; rows push edit/detail pages. Sessions that
 * would connect arrive with the SSH transport, so Connect stays disabled
 * with an honest note rather than faking a session.
 */
export function HostsView(props: HostsViewProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const query = signal("");

  const pushOpen = computed(
    () =>
      workspace.hostEdit() !== null ||
      workspace.keygenOpen() ||
      workspace.importKeyOpen() ||
      workspace.keyDetail() !== "" ||
      workspace.hostImportOpen() ||
      workspace.identityEdit() !== null ||
      workspace.agentKeysOpen(),
  );
  const keyReturn = computed(() => workspace.keyLibraryReturn());
  const returnToHostEdit = () => workspace.returnToHostEdit();

  // Esc returns from a pushed host/key page to the library before the
  // terminal-view Esc binding can fire.
  effect(() => {
    if (!pushOpen()) return;
    return keymap.bind(
      "escape",
      () => {
        workspace.closeHostsPush();
      },
      { when: "always", overFocused: true },
    );
  });

  return (
    <View
      class="absolute inset-0 flex-col bg-base"
      style={{ zIndex: 1 }}
      testID="hosts-view"
    >
      <If when={workspace.hostEdit() !== null}>
        <HostEditPage workspace={workspace} />
      </If>
      <If when={workspace.hostEdit() === null && workspace.keygenOpen()}>
        <KeygenPage workspace={workspace} />
      </If>
      <If
        when={
          workspace.hostEdit() === null &&
          !workspace.keygenOpen() &&
          workspace.importKeyOpen()
        }
      >
        <ImportKeyPage workspace={workspace} />
      </If>
      <If
        when={
          workspace.hostEdit() === null &&
          !workspace.keygenOpen() &&
          !workspace.importKeyOpen() &&
          workspace.keyDetail() !== ""
        }
      >
        <KeyDetailPage workspace={workspace} />
      </If>
      <If
        when={
          workspace.hostEdit() === null &&
          !workspace.keygenOpen() &&
          !workspace.importKeyOpen() &&
          workspace.keyDetail() === "" &&
          workspace.hostImportOpen()
        }
      >
        <HostImportPage workspace={workspace} />
      </If>
      <If
        when={
          workspace.hostEdit() === null &&
          !workspace.keygenOpen() &&
          !workspace.importKeyOpen() &&
          workspace.keyDetail() === "" &&
          !workspace.hostImportOpen() &&
          workspace.identityEdit() !== null
        }
      >
        <IdentityPage workspace={workspace} />
      </If>
      <If
        when={
          workspace.hostEdit() === null &&
          !workspace.keygenOpen() &&
          !workspace.importKeyOpen() &&
          workspace.keyDetail() === "" &&
          !workspace.hostImportOpen() &&
          workspace.identityEdit() === null &&
          workspace.agentKeysOpen()
        }
      >
        <AgentKeysPage workspace={workspace} />
      </If>
      <If when={!pushOpen() && !mobile}>
        <HostsLibrary
          workspace={workspace}
          query={query}
          setQuery={(value) => query.set(value)}
          mobile={false}
        />
      </If>
      <If when={!pushOpen() && mobile}>
        <HostsLibrary
          workspace={workspace}
          query={query}
          setQuery={(value) => query.set(value)}
          mobile={true}
        />
      </If>
    </View>
  );
}

interface HostsLibraryProps {
  workspace: TerminalWorkspace;
  query: Accessor<string>;
  setQuery: (value: string) => void;
  mobile: boolean;
}

function HostsLibrary(props: HostsLibraryProps) {
  const workspace = props.workspace;
  const mobile = props.mobile;
  const tab = computed(() => workspace.hostsTab());
  const data = computed(() => workspace.vault.data());
  const ready = computed(() => workspace.vault.ready());
  const loadError = computed(() => workspace.vault.loadError());
  const storageFailed = computed(() => workspace.vault.storageFailed());
  const keyReturn = computed(() => workspace.keyLibraryReturn());
  const returnToHostEdit = () => workspace.returnToHostEdit();
  const groups = computed(() => groupHosts(data().hosts, props.query()));
  const totalGroups = computed(() => groupHosts(data().hosts, "").length);
  const keys = computed(() => filterKeys(data().keys, props.query()));
  const identities = computed(() =>
    filterIdentities(data().identities, props.query()),
  );
  const summary = computed(() =>
    tab() === "hosts"
      ? t("hosts.hostCount", {
          hosts: data().hosts.length,
          groups: totalGroups(),
        })
      : t("hosts.keyCount", { keys: data().keys.length }),
  );
  const vaultLabel = computed(() =>
    platform.os === "web" ? t("hosts.webStorage") : t("hosts.localEncrypted"),
  );

  const plusMenu = computed(() => tab());

  return (
    <View class="min-h-0 flex-1 flex-col" testID="hosts-library">
      <View
        class={`shrink-0 flex-col gap-2 px-4 ${
          mobile ? "pt-3 pb-2" : "border-b border-sep pt-3.5 pb-3"
        }`}
      >
        <View class="flex-row items-center gap-2">
          <If when={!mobile}>
            <Text
              class="text-(length:--text-callout) font-bold text-ink-title"
              testID="hosts-title"
            >
              {t("hosts.title")}
            </Text>
          </If>
          <Text
            class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-3 tabular-nums"
            style={{ minWidth: 0 }}
            testID="hosts-summary"
          >
            {summary()}
          </Text>
          <If when={tab() === "hosts"}>
            <IconButton
              icon="import"
              label={t("hosts.importHosts")}
              variant="ghost"
              size="sm"
              testID="hosts-import"
              onPress={() => workspace.openHostImport()}
            />
          </If>
          <If when={!mobile && tab() === "keys"}>
            <HostsChip label={vaultLabel()} testID="hosts-vault-chip" />
          </If>
          <If when={!mobile && plusMenu() === "hosts"}>
            <Menu
              trigger={
                <MenuIconTrigger
                  icon="plus"
                  label={t("hosts.addMenu")}
                  controlSize="md"
                  testID="hosts-plus-menu"
                />
              }
              placement="bottom"
              align="end"
            >
              <MenuItem
                icon="plus"
                label={t("hosts.newHost")}
                testID="hosts-menu-new-host"
                onSelect={() => workspace.openHostEdit(null)}
              />
              <MenuItem
                icon="import"
                label={t("hosts.importHosts")}
                testID="hosts-menu-import-hosts"
                onSelect={() => workspace.openHostImport()}
              />
            </Menu>
          </If>
          <If when={!mobile && plusMenu() === "keys"}>
            <Menu
              trigger={
                <MenuIconTrigger
                  icon="plus"
                  label={t("hosts.addMenu")}
                  controlSize="md"
                  testID="hosts-plus-menu"
                />
              }
              placement="bottom"
              align="end"
            >
              <MenuItem
                icon="key"
                label={t("hosts.generatedKey")}
                shortcut="Ed25519"
                testID="hosts-menu-generate-key"
                onSelect={() => workspace.openKeygen()}
              />
              <MenuItem
                icon="folder"
                label={t("hosts.importKey")}
                testID="hosts-menu-import-key"
                onSelect={() => workspace.openImportKey()}
              />
              <MenuItem
                icon="key"
                label={t("hosts.newIdentity")}
                testID="hosts-menu-new-identity"
                onSelect={() => workspace.openIdentityEdit(null)}
              />
              <MenuItem
                icon="server"
                label={t("hosts.agentKey")}
                testID="hosts-menu-agent-key"
                onSelect={() => workspace.openAgentKeys()}
              />
            </Menu>
          </If>
        </View>
        <View class="flex-row flex-wrap items-center gap-2">
          <Segmented<HostsTab>
            value={tab()}
            accessibilityLabel={t("hosts.title")}
            testID="hosts-tabs"
            options={[
              {
                value: "hosts",
                label: t("hosts.tabHosts"),
                testID: "hosts-tab-hosts",
              },
              {
                value: "keys",
                label: t("hosts.tabKeys"),
                testID: "hosts-tab-keys",
              },
            ]}
            onChange={(value) => workspace.setHostsTab(value)}
          />
          <If when={mobile && tab() === "keys"}>
            <HostsChip label={vaultLabel()} testID="hosts-vault-chip" />
          </If>
        </View>
        <TextField
          value={props.query()}
          placeholder={
            tab() === "hosts"
              ? t("hosts.searchHosts")
              : t("hosts.searchKeys")
          }
          accessibilityLabel={
            tab() === "hosts"
              ? t("hosts.searchHosts")
              : t("hosts.searchKeys")
          }
          icon="search"
          maxLength={200}
          onChange={(value) => props.setQuery(value)}
          testID="hosts-search"
        />
        <If when={storageFailed()}>
          <Text
            class="text-(length:--text-micro) text-warning"
            testID="hosts-storage-warning"
          >
            {t("hosts.vaultFailed")}
          </Text>
        </If>
      </View>

      <Scroll
        class="min-h-0 flex-1"
        contentClass={`flex-col gap-3 px-4 py-3 ${mobile ? "pb-20" : ""}`}
        testID="hosts-scroll"
      >
        <If when={keyReturn() !== null}>
          <View
            class="flex-row items-center gap-2 rounded-(--r-input) border border-primary/40 bg-tint px-3 py-2"
            testID="hosts-return-host-banner"
          >
            <Icon name="key" size={14} tone="primary" />
            <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2">
              {t("hosts.keyLibraryBanner")}
            </Text>
            <Button
              label={t("hosts.keyLibraryReturn")}
              variant="secondary"
              size="sm"
              compactTouch={mobile}
              testID="hosts-return-host"
              onPress={returnToHostEdit}
            />
          </View>
        </If>
        <If when={!ready()}>
          <Text
            class="py-8 text-center text-(length:--text-caption) text-ink-3"
            testID="hosts-loading"
          >
            {t("hosts.vaultLoading")}
          </Text>
        </If>
        <If when={ready() && loadError().length > 0}>
          <View
            class="flex-col gap-2 rounded-(--r-input) border border-danger bg-card p-3"
            testID="hosts-load-error"
          >
            <Text class="text-(length:--text-subhead) font-semibold text-danger">
              {t("hosts.vaultFailed")}
            </Text>
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("hosts.errorInvalid")}
            </Text>
          </View>
        </If>

        <If when={ready() && loadError().length === 0 && tab() === "hosts"}>
          <If when={data().hosts.length === 0}>
            <View
              class="items-center justify-center gap-2 py-10"
              testID="hosts-empty"
            >
              <View class="size-10 items-center justify-center rounded-(--r-card) border border-sep bg-elevated">
                <Icon name="server" size={20} tone="ink-3" />
              </View>
              <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                {t("hosts.emptyHostsTitle")}
              </Text>
              <Text class="max-w-[360px] text-center text-(length:--text-caption) text-ink-3">
                {t("hosts.emptyHostsBody")}
              </Text>
              <View class="pt-1">
                <Button
                  label={t("hosts.emptyHostsCta")}
                  icon="plus"
                  variant="primary"
                  size="sm"
                  compactTouch={mobile}
                  testID="hosts-empty-cta"
                  onPress={() => workspace.openHostEdit(null)}
                />
              </View>
            </View>
          </If>
          <If when={data().hosts.length > 0 && groups().length === 0}>
            <View
              class="items-center justify-center gap-2 py-10"
              testID="hosts-no-results"
            >
              <Icon name="search" size={20} tone="ink-3" />
              <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                {t("hosts.noHostResultsTitle")}
              </Text>
              <Text class="max-w-[320px] text-center text-(length:--text-caption) text-ink-3">
                {t("hosts.noHostResultsBody")}
              </Text>
              <Button
                label={t("hosts.clearSearch")}
                variant="secondary"
                size="sm"
                compactTouch={mobile}
                testID="hosts-clear-search"
                onPress={() => props.setQuery("")}
              />
            </View>
          </If>
          <Each of={groups()} key={(group) => group.name}>
            {(group, index) => (
              <HostGroupBlock
                workspace={workspace}
                group={group}
                index={index}
                mobile={mobile}
              />
            )}
          </Each>
          <If when={workspace.hostConnectError().length > 0}>
            <View
              class="flex-row items-center gap-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
              testID="hosts-connect-error"
            >
              <Icon name="warning" size={14} tone="danger-text" />
              <Text class="min-w-0 flex-1 text-(length:--text-caption) text-danger-text">
                {workspace.hostConnectError()}
              </Text>
              <Button
                label={t("hosts.connectErrorDismiss")}
                variant="ghost"
                size="sm"
                compactTouch={mobile}
                testID="hosts-connect-error-dismiss"
                onPress={() => workspace.clearHostConnectError()}
              />
            </View>
          </If>
          <If when={data().hosts.length > 0 && !workspace.canConnectHosts()}>
            <Text
              class="px-1 text-(length:--text-micro) text-ink-3"
              testID="hosts-connect-note"
            >
              {t("hosts.connectUnavailable")}
            </Text>
          </If>
        </If>

        <If when={ready() && loadError().length === 0 && tab() === "keys"}>
          <If when={data().keys.length === 0}>
            <View
              class="items-center justify-center gap-2 py-10"
              testID="hosts-keys-empty"
            >
              <View class="size-10 items-center justify-center rounded-(--r-card) border border-sep bg-elevated">
                <Icon name="key" size={20} tone="ink-3" />
              </View>
              <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                {t("hosts.emptyKeysTitle")}
              </Text>
              <Text class="max-w-[360px] text-center text-(length:--text-caption) text-ink-3">
                {t("hosts.emptyKeysBody")}
              </Text>
              <View class="pt-1">
                <Button
                  label={t("hosts.emptyKeysCta")}
                  icon="key"
                  variant="primary"
                  size="sm"
                  compactTouch={mobile}
                  testID="hosts-keys-empty-cta"
                  onPress={() => workspace.openKeygen()}
                />
              </View>
            </View>
          </If>
          <If when={data().keys.length > 0 && keys().length === 0}>
            <View
              class="items-center justify-center gap-2 py-10"
              testID="hosts-keys-no-results"
            >
              <Icon name="search" size={20} tone="ink-3" />
              <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                {t("hosts.noKeyResultsTitle")}
              </Text>
              <Text class="max-w-[320px] text-center text-(length:--text-caption) text-ink-3">
                {t("hosts.noKeyResultsBody")}
              </Text>
              <Button
                label={t("hosts.clearSearch")}
                variant="secondary"
                size="sm"
                compactTouch={mobile}
                testID="hosts-keys-clear-search"
                onPress={() => props.setQuery("")}
              />
            </View>
          </If>
          <If when={keys().length > 0}>
            <HostsCard testID="hosts-keys-list">
              <Each of={keys()} key={(key) => key.id}>
                {(key, index) => (
                  <KeyRow
                    workspace={workspace}
                    keyItem={key}
                    mobile={mobile}
                    last={index() === keys().length - 1}
                  />
                )}
              </Each>
            </HostsCard>
          </If>
          <View class="flex-row items-center gap-2 pt-2">
            <HostsSectionLabel
              label={t("hosts.identitiesSection")}
              testID="hosts-identities-label"
            />
            <View class="flex-1" />
            <Button
              label={t("hosts.newIdentity")}
              icon="plus"
              variant="ghost"
              size="sm"
              compactTouch={mobile}
              testID="hosts-new-identity"
              onPress={() => workspace.openIdentityEdit(null)}
            />
          </View>
          <If when={data().identities.length === 0}>
            <Text
              class="px-1 text-(length:--text-caption) text-ink-3"
              testID="hosts-identities-empty"
            >
              {t("hosts.identityEmptyBody")}
            </Text>
          </If>
          <If when={data().identities.length > 0 && identities().length === 0}>
            <Text
              class="px-1 text-(length:--text-caption) text-ink-3"
              testID="hosts-identities-no-results"
            >
              {t("hosts.noIdentityResults")}
            </Text>
          </If>
          <If when={identities().length > 0}>
            <HostsCard testID="hosts-identities-list">
              <Each of={identities()} key={(identity) => identity.id}>
                {(identity, index) => (
                  <IdentityRow
                    workspace={workspace}
                    identity={identity}
                    mobile={mobile}
                    last={index() === identities().length - 1}
                  />
                )}
              </Each>
            </HostsCard>
          </If>
          <HostsCard testID="hosts-agent-group">
            <BaseButton
              accessibilityLabel={t("hosts.agentKey")}
              onPress={() => workspace.openAgentKeys()}
              testID="hosts-agent-group-open"
              class="min-h-[52px] flex-row items-center gap-3 px-3 py-2.5 text-left hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none"
            >
              <Icon name="server" size={16} tone="ink-3" />
              <View class="min-w-0 flex-1 flex-col gap-0.5">
                <Text class="text-(length:--text-caption) font-semibold text-ink-1">
                  {t("hosts.agentGroup")}
                </Text>
                <Text class="text-(length:--text-micro) text-ink-3">
                  {t("hosts.agentGroupDesc")}
                </Text>
              </View>
              <HostsChip
                label={t("hosts.agentKeysCount", {
                  count: data().agentKeys.length,
                })}
                testID="hosts-agent-count"
              />
              <Icon name="chevron-right" size={14} tone="ink-3" />
            </BaseButton>
          </HostsCard>
        </If>
      </Scroll>

      <If when={mobile && ready() && loadError().length === 0}>
        <If when={tab() === "hosts"}>
          <BaseButton
            accessibilityLabel={t("hosts.newHost")}
            onPress={() => workspace.openHostEdit(null)}
            testID="hosts-fab"
            class="absolute right-4 bottom-4 size-(--fab-size) items-center justify-center rounded-(--r-capsule) bg-primary hover:opacity-90 active:scale-95 transition-[opacity,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Icon name="plus" size={20} tone="on-accent" />
          </BaseButton>
        </If>
        <If when={tab() === "keys"}>
          <Menu
            trigger={
              <View
                accessibilityLabel={t("hosts.addMenu")}
                testID="hosts-fab"
                class="absolute right-4 bottom-4 size-(--fab-size) items-center justify-center rounded-(--r-capsule) bg-primary hover:opacity-90 active:scale-95 transition-[opacity,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                <Icon name="plus" size={20} tone="on-accent" />
              </View>
            }
            placement="top"
            align="end"
          >
            <MenuItem
              icon="key"
              label={t("hosts.generatedKey")}
              shortcut="Ed25519"
              testID="hosts-mobile-menu-generate-key"
              onSelect={() => workspace.openKeygen()}
            />
            <MenuItem
              icon="folder"
              label={t("hosts.importKey")}
              testID="hosts-mobile-menu-import-key"
              onSelect={() => workspace.openImportKey()}
            />
            <MenuItem
              icon="key"
              label={t("hosts.newIdentity")}
              testID="hosts-mobile-menu-new-identity"
              onSelect={() => workspace.openIdentityEdit(null)}
            />
            <MenuItem
              icon="server"
              label={t("hosts.agentKey")}
              testID="hosts-mobile-menu-agent-key"
              onSelect={() => workspace.openAgentKeys()}
            />
          </Menu>
        </If>
      </If>
    </View>
  );
}

interface HostGroupBlockProps {
  workspace: TerminalWorkspace;
  group: Accessor<HostGroup>;
  index: Accessor<number>;
  mobile: boolean;
}

function HostGroupBlock(props: HostGroupBlockProps) {
  const hosts = computed(() => props.group().hosts);
  return (
    <>
      <Text
        class="px-1 pt-1 text-(length:--text-micro) font-semibold text-ink-3"
        testID={`hosts-group-${props.index()}`}
      >
        {props.group().name.length > 0
          ? props.group().name
          : t("hosts.ungrouped")}
      </Text>
      <HostsCard testID={`hosts-group-card-${props.index()}`}>
        <Each of={hosts()} key={(host) => host.id}>
          {(host, index) => (
            <HostRow
              workspace={props.workspace}
              host={host}
              mobile={props.mobile}
              last={index() === hosts().length - 1}
            />
          )}
        </Each>
      </HostsCard>
    </>
  );
}

interface HostRowProps {
  workspace: TerminalWorkspace;
  host: Accessor<HostEntry>;
  mobile: boolean;
  last: boolean;
}

function HostRow(props: HostRowProps) {
  const host = props.host;
  const services = computed(() => hostServiceLabels(host().services));
  const lastLabel = computed(() =>
    lastConnectedLabel(host().lastConnectedAt, Date.now()),
  );
  return (
    <View
      class={`min-h-[56px] flex-row items-center gap-2 px-3 py-2 ${
        props.last ? "" : "border-b border-sep-row"
      }`}
      testID={`host-row-${host().id}`}
    >
      <BaseButton
        accessibilityLabel={host().name}
        onPress={() => props.workspace.openHostEdit(host().id)}
        testID={`host-open-${host().id}`}
        class="min-w-0 flex-1 flex-row items-center gap-2.5 rounded-(--r-seg) py-1 pr-1 text-left hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none"
      >
        <Icon name={hostPrimaryIcon(host().services)} size={16} tone="ink-3" />
        <View class="min-w-0 flex-1 flex-col gap-0.5">
          <Text
            class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
            testID={`host-name-${host().id}`}
          >
            {host().name}
          </Text>
          <Text
            class="truncate font-mono text-(length:--text-caption) text-ink-3"
            style={{ minWidth: 0 }}
            testID={`host-address-${host().id}`}
          >
            {hostAddressLabel(host().address, host().port)}
          </Text>
        </View>
        <If when={!props.mobile}>
          <View class="flex-row items-center gap-1">
            <Each of={services()} key={(service) => service}>
              {(service) => <HostsChip label={t(hostChipKey(service()))} />}
            </Each>
          </View>
          <Text
            class="text-(length:--text-micro) text-ink-3"
            testID={`host-last-${host().id}`}
          >
            {lastLabel()}
          </Text>
        </If>
      </BaseButton>
      <If when={!props.mobile}>
        <View class="shrink-0 flex-row items-center gap-1">
          <Button
            label={t("hosts.connect")}
            variant="secondary"
            size="sm"
            compactTouch
            disabled={!props.workspace.canConnectHosts()}
            testID={`host-connect-${host().id}`}
            onPress={() => {
              void props.workspace.connectHost(host().id);
            }}
          />
          <Menu
            trigger={
              <MenuIconTrigger
                icon="ellipsis"
                label={t("hosts.connectMenu")}
                controlSize="md"
                testID={`host-connect-menu-${host().id}`}
              />
            }
            placement="bottom"
            align="end"
          >
            <MenuItem
              icon="terminal"
              label={t("hosts.connectTerminal")}
              disabled={!props.workspace.canConnectHosts()}
              testID={`host-connect-terminal-${host().id}`}
              onSelect={() => {
                void props.workspace.connectHost(host().id);
              }}
            />
            <MenuItem
              icon="tunnel"
              label={t("hosts.connectTunnel")}
              disabled={
                !props.workspace.canConnectHosts() ||
                !host().services.includes("tunnel")
              }
              testID={`host-connect-tunnel-${host().id}`}
              onSelect={() => {
                void props.workspace.connectHostTunnel(host().id);
              }}
            />
            <If when={!host().services.includes("tunnel")}>
              <View class="px-2 pb-1 pt-0.5">
                <Text class="text-(length:--text-micro) text-ink-3">
                  {t("hosts.tunnelNotEnabled")}
                </Text>
              </View>
            </If>
            <MenuItem
              icon="folder"
              label={t("hosts.connectSftp")}
              disabled={
                !props.workspace.canConnectHosts() ||
                !host().services.includes("sftp")
              }
              testID={`host-connect-sftp-${host().id}`}
              onSelect={() => {
                void props.workspace.connectHostSftp(host().id);
              }}
            />
            <If when={!host().services.includes("sftp")}>
              <View class="px-2 pb-1 pt-0.5">
                <Text class="text-(length:--text-micro) text-ink-3">
                  {t("hosts.sftpNotEnabled")}
                </Text>
              </View>
            </If>
            <MenuSeparator />
            <MenuItem
              icon="monitor"
              label={t("hosts.connectRdpUnavailable")}
              disabled
              testID={`host-connect-rdp-${host().id}`}
            />
          </Menu>
        </View>
      </If>
      <If when={props.mobile}>
        <Icon name="chevron-right" size={14} tone="ink-3" />
      </If>
    </View>
  );
}

interface IdentityRowProps {
  workspace: TerminalWorkspace;
  identity: Accessor<IdentityEntry>;
  mobile: boolean;
  last: boolean;
}

function IdentityRow(props: IdentityRowProps) {
  const identity = props.identity;
  const refs = computed(() =>
    identityReferences(props.workspace.vault.data(), identity().id).length,
  );
  const meta = computed(() => {
    const item = identity();
    const parts = [
      item.auth === "agent" ? t("hosts.authAgent") : t("hosts.authKey"),
    ];
    if (item.username.length > 0) parts.push(item.username);
    if (item.port !== null) parts.push(String(item.port));
    return parts.join(" · ");
  });
  return (
    <BaseButton
      accessibilityLabel={identity().name}
      onPress={() => props.workspace.openIdentityEdit(identity().id)}
      testID={`identity-row-${identity().id}`}
      class={`min-h-[52px] flex-row items-center gap-3 px-3 py-2 text-left ${
        props.last ? "" : "border-b border-sep-row"
      } hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none`}
    >
      <Icon
        name={identity().auth === "agent" ? "server" : "key"}
        size={16}
        tone="ink-3"
      />
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        <Text
          class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
          testID={`identity-row-name-${identity().id}`}
        >
          {identity().name}
        </Text>
        <Text
          class="truncate text-(length:--text-caption) text-ink-3"
          testID={`identity-row-meta-${identity().id}`}
        >
          {meta()}
        </Text>
      </View>
      <If when={!props.mobile}>
        <HostsChip
          label={t("hosts.identityRefs", { count: refs() })}
          testID={`identity-row-refs-${identity().id}`}
        />
      </If>
      <Icon name="chevron-right" size={14} tone="ink-3" />
    </BaseButton>
  );
}

interface KeyRowProps {
  workspace: TerminalWorkspace;
  keyItem: Accessor<KeyEntry>;
  mobile: boolean;
  last: boolean;
}

function KeyRow(props: KeyRowProps) {
  const key = props.keyItem;
  const refs = computed(() =>
    keyReferenceCount(props.workspace.vault.data(), key().id),
  );
  const meta = computed(
    () =>
      `${algorithmLabel(key().algorithm)} · ${shortFingerprint(key().fingerprint)}`,
  );
  const dateLabel = computed(() =>
    key().source === "imported"
      ? t("hosts.keyImportedOn", { date: formatDate(key().createdAt) })
      : t("hosts.keyCreatedOn", { date: formatDate(key().createdAt) }),
  );
  return (
    <BaseButton
      accessibilityLabel={key().name}
      onPress={() => props.workspace.openKeyDetail(key().id)}
      testID={`key-row-${key().id}`}
      class={`min-h-[56px] flex-row items-center gap-3 px-3 py-2 text-left ${
        props.last ? "" : "border-b border-sep-row"
      } hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none`}
    >
      <Icon name="key" size={16} tone="ink-3" />
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        <Text
          class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
          testID={`key-row-name-${key().id}`}
        >
          {key().name}
        </Text>
        <Text
          class="truncate font-mono text-(length:--text-caption) text-ink-3"
          style={{ minWidth: 0 }}
          testID={`key-row-meta-${key().id}`}
        >
          {meta()}
        </Text>
      </View>
      <If when={!props.mobile}>
        <HostsChip
          label={
            refs() > 0
              ? t("hosts.keyReferenced", { count: refs() })
              : t("hosts.keyUnreferenced")
          }
          testID={`key-row-refs-${key().id}`}
        />
        <Text
          class="text-(length:--text-micro) text-ink-3"
          testID={`key-row-date-${key().id}`}
        >
          {dateLabel()}
        </Text>
      </If>
      <Icon name="chevron-right" size={14} tone="ink-3" />
    </BaseButton>
  );
}
