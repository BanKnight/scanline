import { computed, Picker, Scroll, signal, Text, View } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { hostErrorKey } from "./errors";

import { algorithmLabel, type VaultErrorCode } from "../vault/model";
import { keyNameFromFile } from "../vault/sshImport";
import {
  classifySshKeyImportError,
  importSshPrivateKey,
  type ImportedSshKey,
  type SshKeyImportError,
} from "../vault/sshKey";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import { TextField } from "../ui/TextField";
import {
  HostsCard,
  HostsPushHeader,
  HostsSectionLabel,
  type HostsPushProps,
} from "./HostsShared";
import type { VaultKeyImportError } from "../vault/store";

const MAX_KEY_FILE_BYTES = 128 * 1024;

function keyImportErrorKey(
  error: VaultKeyImportError | SshKeyImportError,
): TranslationKey {
  if (error === "encrypted") return "hosts.importErrEncrypted";
  if (error === "unsupported") return "hosts.importErrUnsupported";
  if (error === "invalid" || error === "keyInvalid") {
    return "hosts.importErrInvalid";
  }
  return hostErrorKey(error as VaultErrorCode);
}

/**
 * Single key-file import push page (design spec §6.2): picks one OpenSSH
 * private key through the system file picker, previews its algorithm and
 * fingerprint, and encrypts it into the local vault. The private key text
 * stays in memory only for this page and is never rendered.
 */
export function ImportKeyPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const fileName = signal("");
  const parsed = signal<ImportedSshKey | null>(null);
  const name = signal("");
  const error = signal("");
  const picking = signal(false);
  const saving = signal(false);
  let pickedPrivateKey = "";

  const meta = computed(() => {
    const current = parsed();
    return current === null
      ? ""
      : `${algorithmLabel(current.algorithm)} · ${current.fingerprint}`;
  });
  const publicKey = computed(() => parsed()?.publicKey ?? "");
  const canImport = computed(
    () =>
      parsed() !== null &&
      !picking() &&
      !saving() &&
      name().trim().length > 0,
  );

  const chooseFile = () => {
    if (picking() || saving()) return;
    error.set("");
    picking.set(true);
    void (async () => {
      try {
        const picked = await Picker.pickFiles({
          multiple: false,
          maxSize: MAX_KEY_FILE_BYTES,
        });
        const first = picked[0];
        if (first === undefined) return;
        fileName.set(first.name);
        if (first.status !== "read" || first.file === null) {
          pickedPrivateKey = "";
          parsed.set(null);
          error.set(t("hosts.importKeyTooLarge"));
          return;
        }
        let text: string;
        try {
          text = await first.file.text();
        } catch {
          pickedPrivateKey = "";
          parsed.set(null);
          error.set(t("hosts.importKeyReadFailed"));
          return;
        }
        let key: ImportedSshKey;
        try {
          key = await importSshPrivateKey(text);
        } catch (cause) {
          pickedPrivateKey = "";
          parsed.set(null);
          error.set(t(keyImportErrorKey(classifySshKeyImportError(cause))));
          return;
        }
        pickedPrivateKey = text;
        parsed.set(key);
        name.set(keyNameFromFile(first.name, workspace.vault.data().keys));
      } catch {
        pickedPrivateKey = "";
        parsed.set(null);
        error.set(t("hosts.importKeyPickerFailed"));
      } finally {
        picking.set(false);
      }
    })();
  };

  const save = () => {
    if (!canImport()) return;
    error.set("");
    saving.set(true);
    void workspace.vault
      .importKey({ name: name(), privateKey: pickedPrivateKey })
      .then((result) => {
        saving.set(false);
        if (!result.ok) {
          error.set(t(keyImportErrorKey(result.error)));
          return;
        }
        pickedPrivateKey = "";
        workspace.closeImportKey();
        workspace.openKeyDetail(result.key.id);
      });
  };

  return (
    <View class="min-h-0 flex-1 flex-col" testID="import-key-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.backKeys")}
          title={t("hosts.importKeyTitle")}
          testID="import-key"
          onBack={() => workspace.closeImportKey()}
        />
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="import-key-scroll"
      >
        <HostsCard testID="import-key-note-card">
          <View class="flex-row items-start gap-2.5 px-3 py-2.5">
            <Icon name="shield" size={16} tone="ink-3" />
            <Text
              class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2"
              testID="import-key-note"
            >
              {t("hosts.importKeyNote")}
            </Text>
          </View>
        </HostsCard>

        <HostsSectionLabel label={t("hosts.importKeyFileLabel")} />
        <HostsCard testID="import-key-file-card">
          <View class="flex-row items-center gap-2.5 px-3 py-2.5">
            <Icon name="key" size={16} tone="ink-3" />
            <View class="min-w-0 flex-1 flex-col gap-0.5">
              <Text
                class="truncate text-(length:--text-subhead) font-semibold text-ink-1"
                testID="import-key-file-name"
              >
                {fileName().length > 0
                  ? fileName()
                  : t("hosts.importKeyNoFile")}
              </Text>
              <If when={parsed() !== null}>
                <Text
                  class="truncate font-mono text-(length:--text-micro) text-ink-3"
                  style={{ minWidth: 0 }}
                  testID="import-key-file-meta"
                >
                  {meta()}
                </Text>
              </If>
            </View>
            <Button
              label={
                parsed() === null
                  ? t("hosts.importKeyChoose")
                  : t("hosts.importKeyChange")
              }
              variant="secondary"
              size="sm"
              compactTouch={mobile}
              busy={picking()}
              disabled={picking() || saving()}
              testID="import-key-choose"
              onPress={chooseFile}
            />
          </View>
        </HostsCard>

        <If when={parsed() !== null}>
          <HostsSectionLabel label={t("hosts.importKeyDetails")} />
          <HostsCard testID="import-key-name-card">
            <View class="flex-col gap-1.5 border-b border-sep-row px-3 py-2.5">
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("hosts.keyName")}
              </Text>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.keyNameDesc")}
              </Text>
              <TextField
                value={name()}
                placeholder={t("hosts.keyNamePlaceholder")}
                accessibilityLabel={t("hosts.keyName")}
                maxLength={64}
                onChange={(value) => name.set(value)}
                testID="import-key-name"
              />
            </View>
            <View class="flex-col gap-1.5 px-3 py-2.5">
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.publicKey")}
              </Text>
              <Text
                class="rounded-(--r-seg) bg-fill-input px-2 py-1.5 font-mono text-(length:--text-micro) text-ink-2"
                style={{ minWidth: 0 }}
                testID="import-key-public"
              >
                {publicKey()}
              </Text>
            </View>
          </HostsCard>
        </If>
      </Scroll>
      <View class="shrink-0 flex-col gap-2 border-t border-sep px-4 py-3">
        <If when={error()}>
          {(message) => (
            <Text
              class="text-(length:--text-caption) text-danger"
              testID="import-key-error"
            >
              {message()}
            </Text>
          )}
        </If>
        <Button
          label={
            saving() ? t("hosts.importingKey") : t("hosts.importKeyCta")
          }
          icon="import"
          variant="primary"
          size="md"
          busy={saving()}
          disabled={!canImport()}
          testID="import-key-cta"
          onPress={save}
        />
      </View>
    </View>
  );
}
