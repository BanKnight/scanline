import {
  computed,
  Scroll,
  signal,
  Text,
  View,
  type JSX,
} from "nsh";
import { t } from "nsh/i18n";
import { hostErrorKey } from "./errors";

import {
  AUTH_METHODS,
  defaultPort,
  HOST_PROTOCOLS,
  HOST_SERVICES,
  type AuthMethod,
  type HostProtocol,
  type HostService,
} from "../vault/model";
import { shortFingerprint } from "../vault/sshKey";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { isMobilePlatform } from "../ui/platform";
import { Segmented } from "../ui/Segmented";
import { Select } from "../ui/Select";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import {
  HostsCard,
  HostsPushHeader,
  HostsSectionLabel,
  serviceDescKey,
  serviceIcon,
  serviceTitleKey,
  type HostsPushProps,
} from "./HostsShared";

const AUTH_LABEL_KEY = {
  password: "hosts.authPassword",
  key: "hosts.authKey",
  agent: "hosts.authAgent",
} as const;

function EditField(props: {
  label: string;
  hint?: string;
  last?: boolean;
  testID: string;
  children: JSX.Element;
}) {
  return (
    <View
      class={`flex-col gap-1.5 px-3 py-2.5 ${
        props.last ? "" : "border-b border-sep-row"
      }`}
      testID={props.testID}
    >
      <Text class="text-(length:--text-caption) text-ink-2">{props.label}</Text>
      <If when={props.hint !== undefined}>
        <Text class="text-(length:--text-micro) text-ink-3">
          {props.hint ?? ""}
        </Text>
      </If>
      {props.children}
    </View>
  );
}

/**
 * Host edit push page (design spec §6.2, `sessions-host-detail.html`):
 * connection, authentication and enabled session types. Edits stay in a
 * local draft until Save writes the vault entry.
 */
export function HostEditPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const target = workspace.hostEdit();
  const hostId = target?.hostId ?? null;
  const existing =
    hostId === null
      ? undefined
      : workspace.vault.data().hosts.find((host) => host.id === hostId);
  // Persisted host record (reactive): the connect menu validates against the
  // saved services, matching workspace.connectHostAs, not the unsaved draft.
  const persistedHost = computed(() =>
    hostId === null
      ? undefined
      : workspace.vault.data().hosts.find((host) => host.id === hostId),
  );
  const persistedTunnel = computed(
    () => persistedHost()?.services.includes("tunnel") === true,
  );
  const persistedSftp = computed(
    () => persistedHost()?.services.includes("sftp") === true,
  );
  const draft = target?.draft ?? null;

  const name = signal(draft?.name ?? existing?.name ?? "");
  const group = signal(draft?.group ?? existing?.group ?? "");
  const protocol = signal<HostProtocol>(
    draft?.protocol ?? existing?.protocol ?? "ssh",
  );
  const address = signal(draft?.address ?? existing?.address ?? "");
  const port = signal(
    draft?.port ?? String(existing?.port ?? defaultPort("ssh")),
  );
  const username = signal(draft?.username ?? existing?.username ?? "");
  const auth = signal<AuthMethod>(
    draft?.auth ?? existing?.auth ?? "password",
  );
  const keyId = signal(draft?.keyId ?? existing?.keyId ?? "");
  const identityId = signal(
    draft?.identityId ?? existing?.identityId ?? "",
  );
  const services = signal<HostService[]>(
    draft?.services ?? existing?.services ?? ["terminal"],
  );
  const error = signal("");
  const saving = signal(false);
  const confirmDelete = signal(false);

  const keys = computed(() => workspace.vault.data().keys);
  const identities = computed(() => workspace.vault.data().identities);
  const selectedKey = computed(() =>
    keys().find((key) => key.id === keyId()),
  );
  const selectedIdentity = computed(() =>
    identities().find((identity) => identity.id === identityId()),
  );
  const title = computed(() => {
    const value = name().trim();
    return value.length > 0
      ? t("hosts.editTitle", { name: value })
      : t("hosts.newHostTitle");
  });

  const changeProtocol = (next: HostProtocol) => {
    const previousDefault = defaultPort(protocol());
    if (port().trim() === String(previousDefault)) {
      port.set(String(defaultPort(next)));
    }
    protocol.set(next);
  };

  const chooseIdentity = (id: string) => {
    identityId.set(id);
    if (id === "") return;
    const identity = identities().find((item) => item.id === id);
    if (identity === undefined) return;
    auth.set(identity.auth);
    keyId.set(identity.keyId);
    if (identity.username.length > 0) username.set(identity.username);
    if (identity.port !== null) port.set(String(identity.port));
  };

  const toggleService = (service: HostService, checked: boolean) => {
    services.update((current) => {
      if (checked) {
        return HOST_SERVICES.filter(
          (item) => item === service || current.includes(item),
        );
      }
      return current.filter((item) => item !== service);
    });
  };

  const currentDraft = () => ({
    name: name(),
    group: group(),
    protocol: protocol(),
    address: address(),
    port: port(),
    username: username(),
    auth: auth(),
    keyId: keyId(),
    identityId: identityId(),
    services: services(),
  });

  const jumpToLibrary = (target: "keys" | "agents") => {
    workspace.openKeyLibraryFromHostEdit(hostId, currentDraft(), target);
  };

  const save = () => {
    if (saving()) return;
    error.set("");
    saving.set(true);
    void workspace.vault
      .saveHost(hostId, currentDraft())
      .then((result) => {
        saving.set(false);
        if (result.ok) {
          workspace.closeHostEdit();
          return;
        }
        error.set(t(hostErrorKey(result.error)));
      });
  };

  const duplicate = () => {
    if (hostId === null) return;
    error.set("");
    void workspace.vault.duplicateHost(hostId).then((result) => {
      if (result.ok) {
        workspace.closeHostEdit();
        return;
      }
      error.set(t(hostErrorKey(result.error)));
    });
  };

  const remove = () => {
    if (hostId === null) return;
    error.set("");
    const removedId = hostId;
    void workspace.vault.deleteHost(removedId).then((result) => {
      if (result.ok) {
        // Deleting a host disconnects and closes its live tunnel tabs so no
        // forward keeps running after the host is gone (spec §6.2).
        workspace.closeTunnelsForHost(removedId);
        workspace.closeSftsForHost(removedId);
        workspace.closeHostEdit();
        return;
      }
      error.set(t(hostErrorKey(result.error)));
    });
  };

  const objectMenu = (
    <Menu
      trigger={
        <MenuIconTrigger
          icon="ellipsis"
          label={t("hosts.hostActions")}
          controlSize="md"
          testID="host-edit-menu"
        />
      }
      placement="bottom"
      align="end"
    >
      <MenuItem
        icon="terminal"
        label={t("hosts.connect")}
        disabled={hostId === null || !workspace.canConnectHosts()}
        testID="host-edit-connect"
        onSelect={() => {
          if (hostId === null) return;
          workspace.closeHostEdit();
          void workspace.connectHost(hostId);
        }}
      />
      <MenuItem
        icon="tunnel"
        label={t("hosts.connectTunnel")}
        disabled={
          hostId === null ||
          !workspace.canConnectHosts() ||
          !persistedTunnel()
        }
        testID="host-edit-connect-tunnel"
        onSelect={() => {
          if (hostId === null) return;
          workspace.closeHostEdit();
          void workspace.connectHostTunnel(hostId);
        }}
      />
      <If when={!persistedTunnel()}>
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
          hostId === null ||
          !workspace.canConnectHosts() ||
          !persistedSftp()
        }
        testID="host-edit-connect-sftp"
        onSelect={() => {
          if (hostId === null) return;
          workspace.closeHostEdit();
          void workspace.connectHostSftp(hostId);
        }}
      />
      <If when={!persistedSftp()}>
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
        testID="host-edit-connect-rdp"
      />
      <MenuSeparator />
      <MenuItem
        icon="copy"
        label={t("hosts.duplicate")}
        testID="host-edit-duplicate"
        onSelect={duplicate}
      />
      <MenuSeparator />
      <MenuItem
        icon="close"
        label={t("hosts.deleteHost")}
        destructive
        testID="host-edit-delete"
        onSelect={() => confirmDelete.set(true)}
      />
    </Menu>
  );

  const authNote = computed(() => {
    if (selectedIdentity() !== undefined) return t("hosts.identityApplied");
    const method = auth();
    if (method === "password") return t("hosts.authPasswordNote");
    if (method === "agent") return t("hosts.authAgentNote");
    return "";
  });

  return (
    <View class="min-h-0 flex-1 flex-col" testID="host-edit-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.back")}
          title={title()}
          testID="host-edit"
          onBack={() => workspace.closeHostEdit()}
        >
          <If when={hostId !== null}>{objectMenu}</If>
        </HostsPushHeader>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="host-edit-scroll"
      >
        <If when={mobile && hostId !== null}>
          <View class="flex-row items-center justify-end">
            <Text class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-3">
              {t("hosts.localEncrypted")}
            </Text>
            {objectMenu}
          </View>
        </If>
        <If when={confirmDelete()}>
          <View
            class="flex-col gap-2 rounded-(--r-input) border border-danger bg-card p-3"
            testID="host-delete-confirm"
          >
            <Text class="text-(length:--text-caption) text-ink-1">
              {t("hosts.deleteHostConfirm", {
                name: name().trim() || t("hosts.newHostTitle"),
              })}
            </Text>
            <View class="flex-row items-center justify-end gap-2">
              <Button
                label={t("hosts.cancel")}
                variant="ghost"
                size="sm"
                testID="host-delete-cancel"
                onPress={() => confirmDelete.set(false)}
              />
              <Button
                label={t("hosts.confirmDelete")}
                variant="danger"
                size="sm"
                testID="host-delete-confirm-button"
                onPress={remove}
              />
            </View>
          </View>
        </If>

        <HostsSectionLabel label={t("hosts.connectionSection")} />
        <HostsCard testID="host-edit-connection">
          <EditField label={t("hosts.hostName")} testID="host-edit-name-row">
            <TextField
              value={name()}
              placeholder={t("hosts.hostName")}
              accessibilityLabel={t("hosts.hostName")}
              maxLength={64}
              onChange={(value) => name.set(value)}
              testID="host-name"
            />
          </EditField>
          <EditField label={t("hosts.group")} testID="host-edit-group-row">
            <TextField
              value={group()}
              placeholder={t("hosts.groupPlaceholder")}
              accessibilityLabel={t("hosts.group")}
              maxLength={40}
              onChange={(value) => group.set(value)}
              testID="host-group"
            />
          </EditField>
          <EditField label={t("hosts.protocol")} testID="host-edit-protocol-row">
            <Select
              value={protocol()}
              accessibilityLabel={t("hosts.protocol")}
              testID="host-protocol-select"
              valueTestID="host-protocol-value"
              options={HOST_PROTOCOLS.map((item) => ({
                value: item,
                title:
                  item === "rdp"
                    ? t("hosts.protocolRdp")
                    : t("hosts.protocolSsh"),
              }))}
              onChange={(value) =>
                changeProtocol(value === "rdp" ? "rdp" : "ssh")
              }
            />
          </EditField>
          <EditField label={t("hosts.address")} testID="host-edit-address-row">
            <TextField
              value={address()}
              placeholder={t("hosts.addressPlaceholder")}
              accessibilityLabel={t("hosts.address")}
              maxLength={253}
              onChange={(value) => address.set(value)}
              testID="host-address"
            />
          </EditField>
          <EditField label={t("hosts.port")} testID="host-edit-port-row">
            <TextField
              value={port()}
              placeholder="22"
              accessibilityLabel={t("hosts.port")}
              maxLength={5}
              onChange={(value) => port.set(value.replace(/[^\d]/g, ""))}
              testID="host-port"
            />
          </EditField>
          <EditField
            label={t("hosts.username")}
            hint={t("hosts.usernameDesc")}
            last
            testID="host-edit-username-row"
          >
            <TextField
              value={username()}
              placeholder={t("hosts.username")}
              accessibilityLabel={t("hosts.username")}
              maxLength={64}
              onChange={(value) => username.set(value)}
              testID="host-username"
            />
          </EditField>
        </HostsCard>

        <HostsSectionLabel label={t("hosts.authSection")} />
        <HostsCard testID="host-edit-auth">
          <EditField
            label={t("hosts.identitySelect")}
            hint={t("hosts.identitySelectDesc")}
            testID="host-edit-identity-row"
          >
            <Select
              value={identityId()}
              accessibilityLabel={t("hosts.identitySelect")}
              testID="host-identity-select"
              valueTestID="host-identity-value"
              placeholder={t("hosts.identityNone")}
              options={[
                { value: "", title: t("hosts.identityNone") },
                ...identities().map((identity) => ({
                  value: identity.id,
                  title: identity.name,
                })),
              ]}
              onChange={chooseIdentity}
            />
          </EditField>
          <EditField
            label={t("hosts.authMethod")}
            hint={authNote()}
            last={
              (auth() !== "key" && auth() !== "agent") || identityId() !== ""
            }
            testID="host-edit-auth-row"
          >
            <Segmented<AuthMethod>
              value={auth()}
              accessibilityLabel={t("hosts.authMethod")}
              disabled={identityId() !== ""}
              testID="host-auth-method"
              options={AUTH_METHODS.map((item) => ({
                value: item,
                label: t(AUTH_LABEL_KEY[item]),
                testID: `host-auth-${item}`,
              }))}
              onChange={(value) => auth.set(value)}
            />
          </EditField>
          <If when={auth() === "agent" && identityId() === ""}>
            <EditField
              label={t("hosts.agentKeysTitle")}
              hint={t("hosts.agentAuthJumpDesc")}
              last
              testID="host-edit-agent-row"
            >
              <View class="flex-row flex-wrap items-center gap-2">
                <Button
                  label={t("hosts.agentKey")}
                  variant="secondary"
                  size="sm"
                  compactTouch={mobile}
                  testID="host-edit-jump-agent-keys"
                  onPress={() => jumpToLibrary("agents")}
                />
              </View>
            </EditField>
          </If>
          <If when={auth() === "key" && identityId() === ""}>
            <EditField
              label={t("hosts.authKeyPick")}
              hint={
                keys().length === 0
                  ? t("hosts.authKeyNoneAvailable")
                  : selectedKey() !== undefined
                    ? shortFingerprint(selectedKey()!.fingerprint)
                    : undefined
              }
              last
              testID="host-edit-key-row"
            >
              <Select
                value={keyId()}
                accessibilityLabel={t("hosts.authKeyPick")}
                testID="host-key-select"
                valueTestID="host-key-value"
                disabled={keys().length === 0}
                placeholder={t("hosts.authKeyNone")}
                options={[
                  { value: "", title: t("hosts.authKeyNone") },
                  ...keys().map((key) => ({
                    value: key.id,
                    title: `${key.name} · ${shortFingerprint(key.fingerprint)}`,
                  })),
                ]}
                onChange={(value) => keyId.set(value)}
              />
              <View class="flex-row flex-wrap items-center gap-2 pt-1">
                <Button
                  label={t("hosts.jumpKeyLibrary")}
                  variant="ghost"
                  size="sm"
                  compactTouch={mobile}
                  testID="host-edit-jump-keys"
                  onPress={() => jumpToLibrary("keys")}
                />
              </View>
            </EditField>
          </If>
        </HostsCard>

        <HostsSectionLabel label={t("hosts.sessionTypesSection")} />
        <HostsCard testID="host-edit-services">
          <Each of={HOST_SERVICES} key={(service) => service}>
            {(service, index) => (
              <View
                class={`min-h-[52px] flex-row items-center gap-3 px-3 py-2 ${
                  index() === HOST_SERVICES.length - 1
                    ? ""
                    : "border-b border-sep-row"
                }`}
                testID={`host-service-row-${service()}`}
              >
                <Icon name={serviceIcon(service())} size={16} tone="ink-3" />
                <View class="min-w-0 flex-1 flex-col gap-0.5">
                  <Text class="text-(length:--text-caption) text-ink-1">
                    {t(serviceTitleKey(service()))}
                  </Text>
                  <Text class="text-(length:--text-micro) text-ink-3">
                    {t(serviceDescKey(service()))}
                  </Text>
                </View>
                <Switch
                  checked={services().includes(service())}
                  accessibilityLabel={t(serviceTitleKey(service()))}
                  testID={`host-service-${service()}`}
                  onChange={(checked) => toggleService(service(), checked)}
                />
              </View>
            )}
          </Each>
        </HostsCard>
      </Scroll>
      <View class="shrink-0 flex-col gap-2 border-t border-sep px-4 py-3">
        <If when={error()}>
          {(message) => (
            <Text
              class="text-(length:--text-caption) text-danger"
              testID="host-edit-error"
            >
              {message()}
            </Text>
          )}
        </If>
        <Button
          label={t("hosts.saveHost")}
          variant="primary"
          size="md"
          busy={saving()}
          disabled={saving()}
          testID="host-save"
          onPress={save}
        />
      </View>
    </View>
  );
}
