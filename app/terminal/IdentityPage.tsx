import {
  computed,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { t } from "nsh/i18n";
import { hostErrorKey } from "./errors";

import {
  identityReferences,
  type IdentityAuth,
} from "../vault/model";
import { shortFingerprint } from "../vault/sshKey";
import { Button } from "../ui/Button";
import { isMobilePlatform } from "../ui/platform";
import { Segmented } from "../ui/Segmented";
import { Select } from "../ui/Select";
import { TextField } from "../ui/TextField";
import {
  HostsCard,
  HostsPushHeader,
  HostsSectionLabel,
  type HostsPushProps,
} from "./HostsShared";

/**
 * Identity entry editor (design spec §6.2): a reusable key/agent + username
 * + port template stored in the key library's second section. Hosts pick an
 * identity to fill their credential and connection defaults.
 */
export function IdentityPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const target = workspace.identityEdit();
  const identityId = target?.identityId ?? null;
  const initial =
    identityId === null
      ? undefined
      : workspace.vault.data().identities.find(
          (identity) => identity.id === identityId,
        );
  const keys = computed(() => workspace.vault.data().keys);
  const name = signal(initial?.name ?? "");
  const auth = signal<IdentityAuth>(initial?.auth ?? "key");
  const keyId = signal(
    initial?.keyId ?? workspace.vault.data().keys[0]?.id ?? "",
  );
  const username = signal(initial?.username ?? "");
  const port = signal(
    initial?.port === null || initial?.port === undefined
      ? ""
      : String(initial.port),
  );
  const error = signal("");
  const saving = signal(false);
  const confirmDelete = signal(false);

  const selectedKey = computed(() =>
    keys().find((key) => key.id === keyId()),
  );
  const refs = computed(() =>
    identityId === null
      ? []
      : identityReferences(workspace.vault.data(), identityId),
  );
  const refNames = computed(() => refs().map((host) => host.name).join(", "));
  const title = computed(() => {
    const value = name().trim();
    return identityId === null
      ? t("hosts.newIdentityTitle")
      : t("hosts.identityTitle", {
          name: value.length > 0 ? value : initial?.name ?? "",
        });
  });

  const save = () => {
    if (saving()) return;
    error.set("");
    saving.set(true);
    void workspace.vault
      .saveIdentity(identityId, {
        name: name(),
        auth: auth(),
        keyId: keyId(),
        username: username(),
        port: port().trim() === "" ? null : port(),
      })
      .then((result) => {
        saving.set(false);
        if (result.ok) {
          workspace.closeIdentityEdit();
          return;
        }
        error.set(t(hostErrorKey(result.error)));
      });
  };

  const remove = () => {
    if (identityId === null) return;
    error.set("");
    void workspace.vault.deleteIdentity(identityId).then((result) => {
      if (result.ok) {
        workspace.closeIdentityEdit();
        return;
      }
      error.set(t(hostErrorKey(result.error)));
    });
  };

  return (
    <View class="min-h-0 flex-1 flex-col" testID="identity-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.backKeys")}
          title={title()}
          testID="identity-edit"
          onBack={() => workspace.closeIdentityEdit()}
        />
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="identity-scroll"
      >
        <HostsSectionLabel label={t("hosts.identitySection")} />
        <HostsCard testID="identity-fields">
          <View class="flex-col gap-1.5 border-b border-sep-row px-3 py-2.5">
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("hosts.identityName")}
            </Text>
            <TextField
              value={name()}
              placeholder={t("hosts.identityNamePlaceholder")}
              accessibilityLabel={t("hosts.identityName")}
              maxLength={64}
              onChange={(value) => name.set(value)}
              testID="identity-name"
            />
          </View>
          <View class="flex-col gap-1.5 border-b border-sep-row px-3 py-2.5">
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("hosts.identityUsername")}
            </Text>
            <TextField
              value={username()}
              placeholder={t("hosts.identityUsername")}
              accessibilityLabel={t("hosts.identityUsername")}
              maxLength={64}
              onChange={(value) => username.set(value)}
              testID="identity-username"
            />
          </View>
          <View class="flex-col gap-1.5 px-3 py-2.5">
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("hosts.identityPort")}
            </Text>
            <Text class="text-(length:--text-micro) text-ink-3">
              {t("hosts.identityPortDesc")}
            </Text>
            <TextField
              value={port()}
              placeholder="22"
              accessibilityLabel={t("hosts.identityPort")}
              maxLength={5}
              onChange={(value) => port.set(value.replace(/[^\d]/g, ""))}
              testID="identity-port"
            />
          </View>
        </HostsCard>

        <HostsSectionLabel label={t("hosts.authSection")} />
        <HostsCard testID="identity-auth">
          <View class="flex-col gap-1.5 border-b border-sep-row px-3 py-2.5">
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("hosts.identityAuth")}
            </Text>
            <Segmented<IdentityAuth>
              value={auth()}
              accessibilityLabel={t("hosts.identityAuth")}
              testID="identity-auth-method"
              options={[
                {
                  value: "key",
                  label: t("hosts.identityAuthKey"),
                  testID: "identity-auth-key",
                },
                {
                  value: "agent",
                  label: t("hosts.identityAuthAgent"),
                  testID: "identity-auth-agent",
                },
              ]}
              onChange={(value) => auth.set(value)}
            />
          </View>
          <If when={auth() === "key"}>
            <View class="flex-col gap-1.5 px-3 py-2.5">
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("hosts.identityKeyPick")}
              </Text>
              <Text class="text-(length:--text-micro) text-ink-3">
                {keys().length === 0
                  ? t("hosts.authKeyNoneAvailable")
                  : selectedKey() !== undefined
                    ? shortFingerprint(selectedKey()!.fingerprint)
                    : t("hosts.identityKeyPick")}
              </Text>
              <Select
                value={keyId()}
                accessibilityLabel={t("hosts.identityKeyPick")}
                testID="identity-key-select"
                valueTestID="identity-key-value"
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
            </View>
          </If>
        </HostsCard>

        <If when={identityId !== null}>
          <HostsSectionLabel label={t("hosts.referencesTitle")} />
          <HostsCard testID="identity-references">
            <View class="px-3 py-2.5">
              <Text
                class="text-(length:--text-caption) text-ink-2"
                testID="identity-reference-names"
              >
                {refs().length > 0 ? refNames() : t("hosts.keyDetailNoRefs")}
              </Text>
            </View>
          </HostsCard>
          <If when={confirmDelete()}>
            <View
              class="flex-col gap-2 rounded-(--r-input) border border-danger bg-card p-3"
              testID="identity-delete-confirm"
            >
              <Text class="text-(length:--text-caption) text-ink-1">
                {t("hosts.deleteIdentityConfirm", { name: name().trim() })}
              </Text>
              <View class="flex-row items-center justify-end gap-2">
                <Button
                  label={t("hosts.cancel")}
                  variant="ghost"
                  size="sm"
                  testID="identity-delete-cancel"
                  onPress={() => confirmDelete.set(false)}
                />
                <Button
                  label={t("hosts.confirmDelete")}
                  variant="danger"
                  size="sm"
                  disabled={refs().length > 0}
                  testID="identity-delete-confirm-button"
                  onPress={remove}
                />
              </View>
            </View>
          </If>
          <If when={refs().length > 0}>
            <Text
              class="px-1 text-(length:--text-micro) text-warning"
              testID="identity-in-use"
            >
              {t("hosts.identityInUse", { names: refNames() })}
            </Text>
          </If>
          <View class="flex-row">
            <Button
              label={t("hosts.deleteIdentity")}
              variant="danger"
              size="sm"
              disabled={refs().length > 0}
              testID="identity-delete"
              onPress={() => confirmDelete.set(true)}
            />
          </View>
        </If>
      </Scroll>
      <View class="shrink-0 flex-col gap-2 border-t border-sep px-4 py-3">
        <If when={error()}>
          {(message) => (
            <Text
              class="text-(length:--text-caption) text-danger"
              testID="identity-error"
            >
              {message()}
            </Text>
          )}
        </If>
        <Button
          label={t("hosts.saveIdentity")}
          variant="primary"
          size="md"
          busy={saving()}
          disabled={saving()}
          testID="identity-save"
          onPress={save}
        />
      </View>
    </View>
  );
}
