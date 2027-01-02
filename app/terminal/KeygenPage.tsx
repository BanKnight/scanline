import { Button as BaseButton } from "nsh/base";
import {
  computed,
  effect,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { hostErrorKey } from "./errors";

import {
  algorithmLabel,
  defaultKeyName,
  KEY_ALGORITHMS,
  type KeyEntry,
} from "../vault/model";
import type { SshKeyAlgorithm } from "../vault/sshKey";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import {
  HostsCard,
  HostsChip,
  HostsPushHeader,
  HostsSectionLabel,
  type HostsPushProps,
} from "./HostsShared";

const ALGO_TITLE: Record<SshKeyAlgorithm, TranslationKey> = {
  ed25519: "hosts.algoEd25519",
  "rsa-4096": "hosts.algoRsa",
  "ecdsa-p256": "hosts.algoEcdsa",
};

const ALGO_DESC: Record<SshKeyAlgorithm, TranslationKey> = {
  ed25519: "hosts.algoEd25519Desc",
  "rsa-4096": "hosts.algoRsaDesc",
  "ecdsa-p256": "hosts.algoEcdsaDesc",
};

/**
 * Key generation push page (design spec §6.2, `sessions-keygen.html`):
 * algorithm choice, inline name, optional passphrase layer, and the closed
 * loop of fingerprint + public key copy. The private key is encrypted into
 * the vault and never shown.
 */
export function KeygenPage(props: HostsPushProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const initialKeys = workspace.vault.data().keys;
  const algorithm = signal<SshKeyAlgorithm>("ed25519");
  const name = signal(defaultKeyName("ed25519", initialKeys));
  const passphraseEnabled = signal(false);
  const passphrase = signal("");
  const busy = signal(false);
  const error = signal("");
  const generated = signal<KeyEntry | null>(null);
  const copied = signal(false);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  let nameEdited = false;

  effect(() => {
    return () => {
      if (copiedTimer !== null) clearTimeout(copiedTimer);
    };
  });

  const generatedTitle = computed(() => {
    const key = generated();
    return key === null ? "" : algorithmLabel(key.algorithm);
  });
  const generatedFingerprint = computed(
    () => generated()?.fingerprint ?? "",
  );
  const generatedPublicKey = computed(() => generated()?.publicKey ?? "");

  const chooseAlgorithm = (next: SshKeyAlgorithm) => {
    if (busy() || generated() !== null) return;
    if (!nameEdited) {
      name.set(defaultKeyName(next, workspace.vault.data().keys));
    }
    algorithm.set(next);
  };

  const generate = () => {
    if (busy()) return;
    error.set("");
    busy.set(true);
    void workspace.vault
      .generateKey({
        name: name(),
        algorithm: algorithm(),
        passphrase: passphraseEnabled() ? passphrase() : "",
      })
      .then((result) => {
        busy.set(false);
        if (!result.ok) {
          error.set(t(hostErrorKey(result.error)));
          return;
        }
        generated.set(result.key);
        passphrase.set("");
      });
  };

  const copyPublic = () => {
    const text = generatedPublicKey();
    if (text.length === 0) return;
    workspace.copyText(text);
    copied.set(true);
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedTimer = null;
      copied.set(false);
    }, 1600);
  };

  return (
    <View class="min-h-0 flex-1 flex-col" testID="keygen-view">
      <If when={!mobile}>
        <HostsPushHeader
          backLabel={t("hosts.backKeys")}
          title={t("hosts.keygenTitle")}
          testID="keygen"
          onBack={() => workspace.closeKeygen()}
        />
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="keygen-scroll"
      >
        <If when={generated() !== null}>
          <HostsCard testID="keygen-result">
            <View class="flex-col gap-2 px-3 py-3">
              <View class="flex-row items-center gap-2">
                <Icon name="check" size={16} tone="success" />
                <Text
                  class="min-w-0 flex-1 text-(length:--text-subhead) font-semibold text-ink-1"
                  testID="keygen-saved"
                >
                  {t("hosts.keygenSaved")}
                </Text>
                <HostsChip label={generatedTitle()} />
              </View>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.fingerprint")}
              </Text>
              <Text
                class="font-mono text-(length:--text-caption) text-ink-1"
                style={{ minWidth: 0 }}
                testID="keygen-fingerprint"
              >
                {generatedFingerprint()}
              </Text>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.publicKey")}
              </Text>
              <Text
                class="rounded-(--r-seg) bg-fill-input px-2 py-1.5 font-mono text-(length:--text-micro) text-ink-2"
                style={{ minWidth: 0 }}
                testID="keygen-public-key"
              >
                {generatedPublicKey()}
              </Text>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("hosts.keyPublicNote")}
              </Text>
              <Button
                label={copied() ? t("hosts.copied") : t("hosts.copyPublic")}
                icon="copy"
                variant="secondary"
                size="sm"
                compactTouch={mobile}
                testID="keygen-copy-public"
                onPress={copyPublic}
              />
            </View>
          </HostsCard>
        </If>

        <If when={generated() === null}>
          <HostsSectionLabel label={t("hosts.algorithm")} />
          <HostsCard testID="keygen-algorithms">
            <Each of={KEY_ALGORITHMS} key={(item) => item}>
              {(item, index) => (
                <BaseButton
                  accessibilityLabel={t(ALGO_TITLE[item()])}
                  selected={algorithm() === item()}
                  disabled={busy()}
                  onPress={() => chooseAlgorithm(item())}
                  testID={`keygen-algo-${item()}`}
                  class={`min-h-[56px] flex-row items-center gap-3 px-3 py-2 text-left transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none ${
                    index() === KEY_ALGORITHMS.length - 1
                      ? ""
                      : "border-b border-sep-row"
                  } ${algorithm() === item() ? "bg-tint" : "hover:bg-tint active:bg-fill-search"}`}
                >
                  <View class="min-w-0 flex-1 flex-col gap-0.5">
                    <Text class="text-(length:--text-caption) font-semibold text-ink-1">
                      {t(ALGO_TITLE[item()])}
                    </Text>
                    <Text class="text-(length:--text-micro) text-ink-3">
                      {t(ALGO_DESC[item()])}
                    </Text>
                  </View>
                  <If when={algorithm() === item()}>
                    <HostsChip
                      label={t("hosts.current")}
                      tone="primary"
                      testID={`keygen-current-${item()}`}
                    />
                  </If>
                  <If when={algorithm() !== item()}>
                    <Icon name="chevron-right" size={14} tone="ink-3" />
                  </If>
                </BaseButton>
              )}
            </Each>
          </HostsCard>

          <HostsSectionLabel label={t("hosts.nameSection")} />
          <HostsCard testID="keygen-name-card">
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
                onChange={(value) => {
                  nameEdited = true;
                  name.set(value);
                }}
                testID="keygen-name"
              />
            </View>
            <View class="min-h-[56px] flex-row items-center gap-3 px-3 py-2">
              <View class="min-w-0 flex-1 flex-col gap-0.5">
                <Text class="text-(length:--text-caption) text-ink-1">
                  {t("hosts.passphrase")}
                </Text>
                <Text class="text-(length:--text-micro) text-ink-3">
                  {t("hosts.passphraseDesc")}
                </Text>
              </View>
              <Switch
                checked={passphraseEnabled()}
                disabled={busy()}
                accessibilityLabel={t("hosts.passphrase")}
                testID="keygen-passphrase-switch"
                onChange={(checked) => passphraseEnabled.set(checked)}
              />
            </View>
            <If when={passphraseEnabled()}>
              <View class="border-t border-sep-row px-3 py-2.5">
                <TextField
                  value={passphrase()}
                  placeholder={t("hosts.passphrasePlaceholder")}
                  accessibilityLabel={t("hosts.passphrasePlaceholder")}
                  masked
                  maxLength={256}
                  onChange={(value) => passphrase.set(value)}
                  testID="keygen-passphrase"
                />
              </View>
            </If>
          </HostsCard>

          <HostsSectionLabel label={t("hosts.afterSection")} />
          <HostsCard testID="keygen-after">
            <View class="px-3 py-2.5">
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("hosts.afterBody")}
              </Text>
            </View>
          </HostsCard>
        </If>
      </Scroll>
      <View class="shrink-0 flex-col gap-2 border-t border-sep px-4 py-3">
        <If when={busy()}>
          <Text
            class="text-(length:--text-micro) text-ink-3"
            testID="keygen-busy"
          >
            {t("hosts.generating")}
          </Text>
        </If>
        <If when={error()}>
          {(message) => (
            <Text
              class="text-(length:--text-caption) text-danger"
              testID="keygen-error"
            >
              {message()}
            </Text>
          )}
        </If>
        <If when={generated() !== null}>
          <Button
            label={t("hosts.done")}
            variant="primary"
            size="md"
            testID="keygen-done"
            onPress={() => workspace.closeKeygen()}
          />
        </If>
        <If when={generated() === null}>
          <Button
            label={
              busy() ? t("hosts.generating") : t("hosts.generateCta")
            }
            icon="key"
            variant="primary"
            size="md"
            busy={busy()}
            disabled={busy()}
            testID="keygen-generate"
            onPress={generate}
          />
        </If>
      </View>
    </View>
  );
}
