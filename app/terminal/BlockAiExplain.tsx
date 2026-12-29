import {
  cleanup,
  computed,
  effect,
  locale,
  signal,
  Text,
  View,
  type Accessor,
} from "nsh";
import { t } from "nsh/i18n";

import { aiProviderName, chatComplete, isLocalAiConfig } from "../ai/client";
import {
  buildExplainMessages,
  buildFixMessages,
  extractCommandCandidate,
} from "../ai/prompts";
import type { AiProviderKind, AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { aiErrorDetails, aiErrorMessage } from "./aiErrorText";
import type { CommandBlock } from "./blocks";
import { clipTextEnd, isRerunAllowed, sanitizeMultilineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

const MAX_EXPLANATION_DISPLAY_CHARS = 6000;

type ExplainPhase = "idle" | "loading" | "done" | "error";

function isIgnored(cause: unknown): boolean {
  return aiErrorDetails(cause).code === "aborted";
}

function aiSignature(ai: AppConfig["ai"]): string {
  return [ai.provider ?? "", ai.endpoint ?? "", ai.model ?? "", ai.apiKeyEnv ?? ""].join(
    "\u0000",
  );
}

export interface BlockAiExplainProps {
  block: Accessor<CommandBlock>;
  panelId: string;
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  onClose: () => void;
  /** Called when the expanded panel lays out; lets the drawer keep it visible. */
  onLayout?: () => void;
  /** Called once a fresh explanation succeeds so it can persist on the block. */
  onExplained?: (result: {
    text: string;
    provider: AiProviderKind;
    model: string;
    local: boolean;
  }) => void;
}

/**
 * Inline failure explanation for one block (M3 feature 14): sends only that
 * block as untrusted JSON context to the configured provider, labels the
 * source explicitly, and gates any generated fix command behind the shared
 * confirmation overlay.
 */
export function BlockAiExplain(props: BlockAiExplainProps) {
  const block = props.block;
  const id = computed(() => block().id);
  const phase = signal<ExplainPhase>("idle");
  const explanation = signal("");
  const errorCode = signal("");
  const errorStatus = signal(0);
  const fixBusy = signal(false);
  const fixError = signal("");
  const fixErrorStatus = signal(0);

  let disposed = false;
  let explainAbort: AbortController | null = null;
  let fixAbort: AbortController | null = null;
  let generation = 0;
  let fixGeneration = 0;
  let lastSignature = "";

  cleanup(() => {
    disposed = true;
    explainAbort?.abort();
    fixAbort?.abort();
  });

  const ai = computed(() => props.config().ai);
  const unconfigured = computed(() => ai().provider === null);
  const source = computed(() => {
    const provider = ai().provider;
    if (provider === null) return "";
    return isLocalAiConfig(ai())
      ? t("ai.sourceLocal", { provider: aiProviderName(provider) })
      : t("ai.sourceRemote", { provider: aiProviderName(provider) });
  });
  const displayExplanation = computed(() =>
    clipTextEnd(explanation(), MAX_EXPLANATION_DISPLAY_CHARS),
  );

  function startExplain() {
    if (disposed || ai().provider === null) return;
    explainAbort?.abort();
    fixAbort?.abort();
    fixGeneration += 1;
    fixBusy.set(false);
    fixError.set("");
    fixErrorStatus.set(0);
    const controller = new AbortController();
    explainAbort = controller;
    const gen = ++generation;
    const config = ai();
    const target = block();
    phase.set("loading");
    explanation.set("");
    errorCode.set("");
    errorStatus.set(0);
    void chatComplete(config, buildExplainMessages(target, locale()), {
      signal: controller.signal,
    })
      .then((result) => {
        if (explained(gen, controller)) return;
        const text = sanitizeMultilineText(result.text);
        explanation.set(text);
        phase.set("done");
        // Always record a fresh explanation: regenerating after a config or
        // prompt change must update the persisted text and its audit event.
        props.onExplained?.({
          text,
          provider: result.provider,
          model: result.model,
          local: isLocalAiConfig(config),
        });
      })
      .catch((cause) => {
        if (explained(gen, controller)) return;
        if (isIgnored(cause)) return;
        const details = aiErrorDetails(cause);
        errorCode.set(details.code);
        errorStatus.set(details.status);
        phase.set("error");
      });
  }

  function explained(gen: number, controller: AbortController): boolean {
    if (explainAbort === controller) explainAbort = null;
    return disposed || generation !== gen;
  }

  function startFix() {
    if (disposed || fixBusy() || ai().provider === null) return;
    fixAbort?.abort();
    const controller = new AbortController();
    fixAbort = controller;
    const gen = ++fixGeneration;
    const config = ai();
    const target = block();
    fixBusy.set(true);
    fixError.set("");
    fixErrorStatus.set(0);
    void chatComplete(config, buildFixMessages(target, locale()), {
      signal: controller.signal,
    })
      .then((result) => {
        if (fixAbort === controller) fixAbort = null;
        if (disposed || fixGeneration !== gen) return;
        const candidate = extractCommandCandidate(result.text);
        if (candidate.length === 0 || !isRerunAllowed(candidate)) {
          fixError.set("fix-invalid");
          return;
        }
        if (!props.workspace.requestAiCommand(props.panelId, candidate)) {
          fixError.set(
            props.workspace.commandGate(props.panelId) === "prompt"
              ? "insert-failed"
              : "fix-unavailable",
          );
        }
      })
      .catch((cause) => {
        if (fixAbort === controller) fixAbort = null;
        if (disposed || fixGeneration !== gen || isIgnored(cause)) return;
        const details = aiErrorDetails(cause);
        fixError.set(details.code);
        fixErrorStatus.set(details.status);
      })
      .finally(() => {
        if (!disposed && fixGeneration === gen) fixBusy.set(false);
      });
  }

  // Auto-run once when a provider is configured; regenerating is explicit.
  // Reading `ai` through the signature comparison avoids restarting on theme
  // or font edits while still following provider/model changes.
  effect(() => {
    const current = ai();
    const signature = aiSignature(current);
    if (signature === lastSignature) return;
    const timer = setTimeout(() => {
      if (disposed) return;
      // Commit only when the timer actually runs: a same-tick cleanup may
      // cancel this timer before any explain starts, and a later re-run with
      // the same signature must still schedule.
      if (signature === lastSignature) return;
      lastSignature = signature;
      if (current.provider === null) {
        explainAbort?.abort();
        fixAbort?.abort();
        fixGeneration += 1;
        fixBusy.set(false);
        fixError.set("");
        fixErrorStatus.set(0);
        explanation.set("");
        phase.set("idle");
        return;
      }
      startExplain();
    }, 0);
    return () => clearTimeout(timer);
  });

  return (
    <View
      class="mx-2.5 mb-2 flex-col overflow-hidden rounded-(--r-seg) border border-term-sep bg-term-elev"
      testID={`block-explain-panel-${id()}`}
      onLayout={props.onLayout}
    >
      <View class="flex-row items-center gap-1.5 bg-term-brand-tint px-2.5 py-2">
        <Icon name="sparkles" size={13} tone="term-brand" />
        <Text class="flex-1 truncate text-(length:--text-caption) font-semibold text-term-brand">
          {t("ai.explainTitle")}
        </Text>
        <IconButton
          icon="close"
          size="sm"
          variant="term-ghost"
          label={t("ai.close")}
          testID={`block-ai-close-${id()}`}
          onPress={props.onClose}
        />
      </View>
      <View class="flex-col gap-1.5 px-2.5 pb-2 pt-1.5">
      <If when={!unconfigured()}>
        <Text
          class="text-(length:--text-micro) text-term-ink-2"
          testID={`block-explain-source-${id()}`}
        >
          {`${t("ai.onlyThisBlock")} · ${source()}`}
        </Text>
      </If>
      <If when={unconfigured()}>
        <View
          class="flex-col gap-1 rounded-(--r-seg) border border-term-sep bg-term-card px-2 py-1.5"
          testID={`block-explain-hint-${id()}`}
        >
          <Text class="text-(length:--text-caption) text-term-ink-2">
            {t("blocks.aiUnavailable")}
          </Text>
          <Text class="text-(length:--text-micro) text-term-ink-2">
            {t("ai.guideHint")}
          </Text>
        </View>
      </If>
      <If when={phase() === "loading"}>
        <Text
          class="text-(length:--text-caption) text-term-ink-2"
          testID={`block-explain-loading-${id()}`}
        >
          {t("ai.explainLoading")}
        </Text>
      </If>
      <If when={phase() === "error"}>
        <Text
          class="text-(length:--text-caption) text-term-danger"
          testID={`block-ai-error-${id()}`}
        >
          {aiErrorMessage(errorCode(), errorStatus())}
        </Text>
      </If>
      <If when={phase() === "done"}>
        <Text
          class="text-(length:--text-caption) text-term-ink"
          testID={`block-explain-text-${id()}`}
        >
          {displayExplanation()}
        </Text>
        <View class="flex-col gap-1.5 pt-0.5">
          <View class="flex-row flex-wrap items-center gap-1.5">
            <Button
              label={t("ai.copyExplanation")}
              icon="copy"
              size="sm"
              variant="term-ghost"
              testID={`block-ai-copy-${id()}`}
              onPress={() => props.workspace.copyText(explanation())}
            />
            <Button
              label={t("ai.regenerate")}
              icon="rerun"
              size="sm"
              variant="term-ghost"
              testID={`block-ai-regen-${id()}`}
              onPress={startExplain}
            />
          </View>
          <View class="flex-row items-center">
            <Button
              label={t("ai.generateFix")}
              icon="sparkles"
              size="sm"
              variant="term-brand"
              busy={fixBusy()}
              testID={`block-ai-fix-${id()}`}
              onPress={startFix}
            />
          </View>
        </View>
      </If>
      <If when={phase() === "error"}>
        <View class="flex-row items-center gap-1.5">
          <Button
            label={t("ai.regenerate")}
            icon="rerun"
            size="sm"
            variant="term-ghost"
            testID={`block-ai-retry-${id()}`}
            onPress={startExplain}
          />
        </View>
      </If>
      <If when={fixError().length > 0}>
        <Text
          class="text-(length:--text-micro) text-term-danger"
          testID={`block-ai-fix-error-${id()}`}
        >
          {aiErrorMessage(fixError(), fixErrorStatus())}
        </Text>
      </If>
      </View>
    </View>
  );
}
