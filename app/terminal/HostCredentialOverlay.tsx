import { computed, horizontalSizeClass, keymap, signal, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { TextField } from "../ui/TextField";
import type { HostCredentialRequest } from "./hostConnect";
import { sanitizeInlineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

export interface HostCredentialOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Global credential prompt shown right before a host connection (feature
 * 26): a login password or an unlock passphrase for a protected private key.
 * The value lives only in this component until submit and is never stored,
 * logged or written to disk. Esc / Cancel / Android back cancels the
 * connection.
 */
export function HostCredentialOverlay(props: HostCredentialOverlayProps) {
  const workspace = props.workspace;
  const value = signal("");
  const request = computed<HostCredentialRequest | null>(() =>
    workspace.hostCredentialRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const password = computed(() => request()?.kind === "password");
  const title = computed(() =>
    password() ? t("hostCredential.titlePassword") : t("hostCredential.titlePassphrase"),
  );
  const note = computed(() =>
    password() ? t("hostCredential.notePassword") : t("hostCredential.notePassphrase"),
  );
  const label = computed(() =>
    password() ? t("hostCredential.passwordLabel") : t("hostCredential.passphraseLabel"),
  );
  const placeholder = computed(() =>
    password()
      ? t("hostCredential.passwordPlaceholder")
      : t("hostCredential.passphrasePlaceholder"),
  );
  const source = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("hostCredential.source", {
      host: sanitizeInlineText(current.hostName),
      user: sanitizeInlineText(current.username),
      address: sanitizeInlineText(current.address),
      port: String(current.port),
    });
  });
  const error = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.error);
  });
  const canSubmit = computed(() => value().length > 0);

  keymap.bind("escape", () => workspace.dismissHostCredential(), {
    when: "always",
    overFocused: true,
  });

  const submit = () => {
    if (!canSubmit()) return;
    const secret = value();
    value.set("");
    workspace.resolveHostCredential(secret);
  };
  const cancel = () => {
    value.set("");
    workspace.dismissHostCredential();
  };

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="host-credential-overlay"
      style={{ zIndex: 22 }}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={title()}
        class={`${compact() ? "w-full" : "w-[480px]"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)",
        }}
        testID="host-credential-card"
      >
        <View class="flex-row items-center gap-2 px-4 py-3">
          <Icon name="key" size={16} tone="brand" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-ink-1"
            testID="host-credential-title"
          >
            {title()}
          </Text>
        </View>
        <Text
          class="px-4 text-(length:--text-footnote) text-ink-2"
          testID="host-credential-source"
        >
          {source()}
        </Text>
        <View class="px-4 pt-3">
          <Text
            class="pb-1.5 text-(length:--text-caption) text-ink-2"
            testID="host-credential-label"
          >
            {label()}
          </Text>
          <TextField
            value={value()}
            placeholder={placeholder()}
            accessibilityLabel={label()}
            masked
            autoFocus
            maxLength={256}
            size="md"
            onChange={(next) => value.set(next)}
            onSubmit={submit}
            testID="host-credential-input"
          />
        </View>
        <If when={error().length > 0}>
          <Text
            class="px-4 pt-2 text-(length:--text-caption) text-danger-text"
            testID="host-credential-error"
          >
            {error()}
          </Text>
        </If>
        <Text
          class="px-4 pt-2 text-(length:--text-micro) text-ink-3"
          testID="host-credential-note"
        >
          {note()}
        </Text>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("hostCredential.cancel")}
              size="lg"
              variant="secondary"
              compactTouch
              testID="host-credential-cancel"
              onPress={cancel}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("hostCredential.connect")}
              icon="check"
              size="lg"
              variant="primary"
              compactTouch
              disabled={!canSubmit()}
              testID="host-credential-submit"
              onPress={submit}
            />
          </View>
        </View>
      </View>
    </View>
  );
}
