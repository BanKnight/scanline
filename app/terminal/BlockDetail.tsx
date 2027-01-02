import {
  cleanup,
  computed,
  horizontalSizeClass,
  keymap,
  locale,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { t } from "nsh/i18n";

import { aiProviderName, chatComplete, isLocalAiConfig } from "../ai/client";
import { buildExplainMessages } from "../ai/prompts";
import type { AiProviderKind, AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { chromeInsets, isMobilePlatform } from "../ui/platform";
import { aiErrorDetails, aiErrorMessage } from "./aiErrorText";
import { programKindKey } from "./agent";
import type { CommandBlock } from "./blocks";
import {
  blockCommandDisplay,
  blockDuration,
  blockTitle,
  isBlockFailure,
} from "./blockView";
import { clipTextEnd, sanitizeInlineText, sanitizeMultilineText } from "./safeText";
import { clockTime } from "./trust";
import { relativeAge } from "./trustText";
import type { TerminalWorkspace } from "./workspace";

const MAX_OUTPUT_DISPLAY_CHARS = 20_000;
const MAX_OUTPUT_LINES = 400;
// Running blocks refresh on every block revision (~80 ms), so keep the live
// view small; the finished block renders the full output once.
const MAX_RUNNING_DISPLAY_CHARS = 8_000;
const MAX_RUNNING_LINES = 120;

export interface BlockDetailProps {
  workspace: TerminalWorkspace;
  config: AppConfig | (() => AppConfig);
}

function aiSourceLabel(provider: string, local: boolean | undefined): string {
  const known =
    provider === "ollama" || provider === "openai" || provider === "anthropic"
      ? aiProviderName(provider as AiProviderKind)
      : sanitizeInlineText(provider);
  return local === true
    ? t("ai.sourceLocal", { provider: known })
    : t("ai.sourceRemote", { provider: known });
}

interface TimelineItem {
  key: string;
  at: number;
  text: string;
}

/**
 * Block detail push view (M4 feature 20, `block-detail.html`): metadata
 * chips, the full command and output, the block-scoped AI explanation and
 * the audit trail (created / execution or approval / exit / AI) that replays
 * the command's whole life from the single block store.
 */
export function BlockDetail(props: BlockDetailProps) {
  const workspace = props.workspace;
  const compact = computed(() => horizontalSizeClass() === "compact");
  const mobile = isMobilePlatform();
  const config = computed(() =>
    typeof props.config === "function" ? props.config() : props.config,
  );
  const target = computed(() => workspace.blockDetail());
  // Resolves live session blocks and persisted history snapshots alike;
  // `blockDetailEntry` reads the block revision and history records signals.
  const detail = computed(() => {
    const current = target();
    return current === null
      ? null
      : workspace.blockDetailEntry(current.panelId, current.blockId);
  });
  const block = computed<CommandBlock | null>(() => detail()?.block ?? null);

  const title = computed(() => {
    const current = block();
    if (current === null) return "";
    return blockTitle(current.command, t("blocks.untitled"));
  });
  const commandText = computed(() => {
    const current = block();
    return current === null ? "" : blockCommandDisplay(current.command);
  });
  const outputLines = computed<string[]>(() => {
    const current = block();
    if (current === null || current.output.length === 0) return [];
    const running = current.state === "running";
    const clean = sanitizeMultilineText(
      clipTextEnd(
        current.output,
        running ? MAX_RUNNING_DISPLAY_CHARS : MAX_OUTPUT_DISPLAY_CHARS,
      ),
    );
    return clean.split("\n").slice(0, running ? MAX_RUNNING_LINES : MAX_OUTPUT_LINES);
  });
  const failure = computed(() => {
    const current = block();
    return current !== null && isBlockFailure(current);
  });
  const sessionLabel = computed(() => {
    const label = sanitizeInlineText(detail()?.sessionTitle ?? "");
    return label.length > 0 ? label : t("terminal.label");
  });
  const programLabel = computed(() => {
    const current = block();
    if (current === null) return "";
    const parts: string[] = [];
    if (current.programApp !== null) parts.push(current.programApp);
    if (current.programTitle !== null) parts.push(current.programTitle);
    if (current.programKind !== null) {
      parts.push(t(programKindKey(current.programKind)));
    }
    if (current.programMessage !== null) {
      parts.push(current.programMessage);
    }
    return parts.join(" · ");
  });
  const status = computed(() => {
    const current = block();
    if (current === null) return { dot: "bg-ink-3", text: "" };
    if (current.state === "running") {
      return { dot: "bg-warning", text: t("blockDetail.statusRunning") };
    }
    if (isBlockFailure(current)) {
      return {
        dot: "bg-danger",
        text: t("blockDetail.statusFailed", { code: current.exitCode ?? 0 }),
      };
    }
    if (current.state === "done") {
      return { dot: "bg-success", text: t("blockDetail.statusOk") };
    }
    return { dot: "bg-ink-3", text: t("blockDetail.statusRunning") };
  });
  const durationLabel = computed(() => {
    const current = block();
    if (current === null) return "";
    const duration = blockDuration(current);
    return duration.length > 0 ? t("blockDetail.duration", { duration }) : "";
  });
  const ageLabel = computed(() => {
    const current = block();
    if (current === null) return "";
    return relativeAge(current.startedAt, Date.now(), t);
  });
  const originLabel = computed(() => {
    const current = block();
    if (current === null) return "";
    if (current.origin === "agent") return t("blockDetail.originAgent");
    if (current.origin === "nl_confirmed") return t("blockDetail.originNl");
    return t("blockDetail.originUser");
  });
  const approvalLabel = computed(() => {
    const current = block();
    if (current === null || current.approval === null) return "";
    const actor = sanitizeInlineText(current.approval.actor);
    if (current.approval.decision === "deny") {
      return t("blockDetail.approvalDeny");
    }
    if (current.approval.decision === "allowlist") {
      return t("blockDetail.approvalAllowlist", { actor });
    }
    return t("blockDetail.approvalAllow", { actor });
  });
  const aiExplain = computed(() => block()?.aiExplain ?? null);
  const aiText = computed(() => {
    const explain = aiExplain();
    return explain === null
      ? ""
      : clipTextEnd(sanitizeMultilineText(explain.text), 6000);
  });
  const aiSource = computed(() => {
    const explain = aiExplain();
    return explain === null
      ? ""
      : aiSourceLabel(explain.provider, explain.local);
  });
  const aiConfig = computed(() => config().ai);
  const aiUnconfigured = computed(() => aiConfig().provider === null);
  const aiDisabled = computed(() => !aiConfig().explain);
  const aiUnavailable = computed(() => aiUnconfigured() || aiDisabled());

  const aiLoading = signal(false);
  const aiErrorCode = signal("");
  const aiErrorStatus = signal(0);
  let disposed = false;
  let aiAbort: AbortController | null = null;
  let aiGeneration = 0;

  cleanup(() => {
    disposed = true;
    aiAbort?.abort();
  });

  function startExplain() {
    const currentTarget = target();
    const current = block();
    const ai = aiConfig();
    if (
      disposed ||
      aiLoading() ||
      currentTarget === null ||
      current === null ||
      ai.provider === null ||
      !ai.explain
    ) {
      return;
    }
    aiAbort?.abort();
    const controller = new AbortController();
    aiAbort = controller;
    const gen = ++aiGeneration;
    aiLoading.set(true);
    aiErrorCode.set("");
    aiErrorStatus.set(0);
    void chatComplete(ai, buildExplainMessages(current, locale()), {
      signal: controller.signal,
    })
      .then((result) => {
        if (aiAbort === controller) aiAbort = null;
        if (disposed || aiGeneration !== gen) return;
        aiLoading.set(false);
        const text = sanitizeMultilineText(result.text);
        workspace.recordAiExplain(
          currentTarget.panelId,
          currentTarget.blockId,
          result.provider,
          result.model,
          text,
          isLocalAiConfig(ai),
        );
      })
      .catch((cause) => {
        if (aiAbort === controller) aiAbort = null;
        if (disposed || aiGeneration !== gen) return;
        aiLoading.set(false);
        const details = aiErrorDetails(cause);
        if (details.code === "aborted") return;
        aiErrorCode.set(details.code);
        aiErrorStatus.set(details.status);
      });
  }

  const timeline = computed<TimelineItem[]>(() => {
    const current = block();
    if (current === null) return [];
    workspace.auditEvents();
    const events = workspace.blockAuditEvents(current.id);
    const items: TimelineItem[] = [];
    items.push({
      key: "created",
      at: current.startedAt,
      text: t("blockDetail.auditCreated", { session: sessionLabel() }),
    });
    const denyEvent = events.find((event) => event.kind === "deny");
    const ruleHitEvent = events.find((event) => event.kind === "rule-hit");
    const inBandEvent = events.find((event) => event.channel === "in-band");
    if (inBandEvent !== undefined) {
      items.push({
        key: "channel",
        at: inBandEvent.at,
        text: t("blockDetail.auditInBand"),
      });
    }
    if (ruleHitEvent !== undefined) {
      items.push({
        key: "rule-hit",
        at: ruleHitEvent.at,
        text: t("blockDetail.auditRuleHit", {
          pattern: sanitizeInlineText(ruleHitEvent.rulePattern ?? ""),
        }),
      });
    }
    if (current.approval !== null) {
      const actor = sanitizeInlineText(current.approval.actor);
      if (current.approval.decision === "deny") {
        items.push({
          key: "approval",
          at: current.approval.at,
          text: t("blockDetail.auditDeny", { actor }),
        });
      } else {
        const decision =
          current.approval.decision === "allowlist"
            ? t("approval.allowlist")
            : t("approval.allowOnce");
        items.push({
          key: "approval",
          at: current.approval.at,
          text: t("blockDetail.auditApproval", { decision, actor }),
        });
      }
    } else if (denyEvent !== undefined) {
      items.push({
        key: "deny",
        at: denyEvent.at,
        text: t("blockDetail.auditDeny", {
          actor: sanitizeInlineText(denyEvent.actor ?? ""),
        }),
      });
    } else if (ruleHitEvent === undefined) {
      items.push({
        key: "local",
        at: current.executedAt ?? current.startedAt,
        text: t("blockDetail.auditLocal"),
      });
    }
    if (current.state === "running") {
      items.push({
        key: "running",
        at: current.executedAt ?? current.startedAt,
        text: t("blockDetail.auditRunning"),
      });
    } else if (current.state === "done") {
      const duration = blockDuration(current);
      items.push({
        key: "exit",
        at: current.endedAt ?? current.startedAt,
        text:
          current.exitCode !== null
            ? t("blockDetail.auditExit", {
                code: current.exitCode,
                duration: duration.length > 0 ? duration : "—",
              })
            : t("blockDetail.auditRunning"),
      });
    }
    if (current.aiExplain !== null) {
      items.push({
        key: "ai",
        at: current.aiExplain.createdAt,
        text: t("blockDetail.auditAi", {
          source: aiSourceLabel(
            current.aiExplain.provider,
            current.aiExplain.local,
          ),
        }),
      });
    }
    return items.sort((left, right) => left.at - right.at);
  });

  function exportBlock() {
    const current = block();
    if (current === null) return;
    const command = sanitizeMultilineText(current.command);
    const output = sanitizeMultilineText(current.output);
    const parts = [`$ ${command}`];
    if (output.length > 0) parts.push("", output);
    workspace.copyText(parts.join("\n"));
  }

  keymap.bind("escape", () => workspace.closeBlockDetail(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute right-0 flex-col bg-base"
      style={{ zIndex: 15, ...chromeInsets(), ...(mobile ? { top: 0 } : {}) }}
      testID="block-detail-view"
    >
      <View class={`${mobile ? "h-(--appbar-h)" : "h-[44px]"} shrink-0 flex-row items-center gap-2.5 border-b border-sep px-4`}>
        <View
          role="button"
          accessibilityLabel={t("blockDetail.back")}
          class={`flex-row items-center gap-1 rounded-(--r-seg) py-1 pr-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none ${compact() ? "min-h-[44px]" : ""}`}
          testID="block-detail-back"
          onPress={() => workspace.closeBlockDetail()}
        >
          <Icon name="chevron-left" size={16} tone="primary" />
          <Text class="text-(length:--text-subhead) font-semibold text-primary">
            {t("blockDetail.back")}
          </Text>
        </View>
        <Text
          class="min-w-0 flex-1 truncate text-(length:--text-callout) font-bold text-ink-title"
          testID="block-detail-title"
        >
          {block() === null
            ? t("blockDetail.menu")
            : t("blockDetail.title", { title: title() })}
        </Text>
        <Menu
          trigger={
            <MenuIconTrigger
              icon="ellipsis"
              label={t("blockDetail.menu")}
              controlSize="md"
              testID="block-detail-menu"
            />
          }
          placement="bottom"
          align="end"
        >
          <MenuItem
            icon="star"
            label={
              block()?.starred === true
                ? t("blockDetail.unstar")
                : t("blockDetail.star")
            }
            disabled={block() === null}
            testID="block-detail-star"
            onSelect={() => {
              const current = target();
              const b = block();
              if (current !== null && b !== null) {
                workspace.toggleBlockStar(current.panelId, b.id);
              }
            }}
          />
          <MenuItem
            icon="copy"
            label={t("blockDetail.copyCommand")}
            disabled={block() === null}
            testID="block-detail-copy"
            onSelect={() => {
              const b = block();
              if (b !== null) {
                workspace.copyText(sanitizeMultilineText(b.command));
              }
            }}
          />
          <MenuItem
            icon="export"
            label={t("blockDetail.export")}
            disabled={block() === null}
            testID="block-detail-export"
            onSelect={exportBlock}
          />
          <MenuSeparator />
          <MenuItem
            icon="close"
            label={t("blockDetail.delete")}
            destructive
            disabled={block() === null}
            testID="block-detail-delete"
            onSelect={() => {
              const current = target();
              const b = block();
              if (current !== null && b !== null) {
                workspace.deleteBlock(current.panelId, b.id);
              }
            }}
          />
        </Menu>
      </View>
      <If
        when={block() !== null}
        else={
          <View class="flex-1 items-center justify-center px-4" testID="block-detail-missing">
            <Text class="text-(length:--text-caption) text-ink-3">
              {t("blocks.empty")}
            </Text>
          </View>
        }
      >
        <Scroll
          class="flex-1 min-h-0"
          contentClass="flex-col px-4 pb-4"
          testID="block-detail-body"
        >
          <View class="flex-row flex-wrap items-center gap-2 pt-3.5">
            <View
              class="flex-row items-center gap-1.5 rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
              testID="block-detail-status"
            >
              <View class={`size-1.5 shrink-0 rounded-full ${status().dot}`} />
              <Text class="text-(length:--text-micro) text-ink-2">
                {status().text}
              </Text>
            </View>
            <View
              class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
              testID="block-detail-age"
            >
              <Text class="text-(length:--text-micro) text-ink-2">
                {ageLabel()}
              </Text>
            </View>
            <If when={durationLabel().length > 0}>
              <View
                class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
                testID="block-detail-duration"
              >
                <Text class="text-(length:--text-micro) text-ink-2">
                  {durationLabel()}
                </Text>
              </View>
            </If>
            <View
              class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
              testID="block-detail-session"
            >
              <Text class="text-(length:--text-micro) text-ink-2">
                {sessionLabel()}
              </Text>
            </View>
            <View
              class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
              testID="block-detail-origin"
            >
              <Text class="text-(length:--text-micro) text-ink-2">
                {originLabel()}
              </Text>
            </View>
            <If when={approvalLabel().length > 0}>
              <View
                class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
                testID="block-detail-approval"
              >
                <Text class="text-(length:--text-micro) text-ink-2">
                  {approvalLabel()}
                </Text>
              </View>
            </If>
            <If when={programLabel().length > 0}>
              <View
                class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
                testID="block-detail-program"
              >
                <Text class="text-(length:--text-micro) text-ink-2">
                  {programLabel()}
                </Text>
              </View>
            </If>
            <If when={block()?.starred === true}>
              <View
                class="flex-row items-center gap-1 rounded-(--r-chip) border border-sep bg-card px-2 py-0.5"
                testID="block-detail-starred"
              >
                <Icon name="star" size={11} tone="warning-text" />
                <Text class="text-(length:--text-micro) text-ink-2">
                  {t("blockDetail.starred")}
                </Text>
              </View>
            </If>
          </View>

          <View class="mt-3.5">
            <View class="mb-2 flex-row items-center gap-2">
              <Text class="text-(length:--text-caption) font-semibold text-ink-2">
                {t("blockDetail.sectionCommand")}
              </Text>
            </View>
            <View class="rounded-(--r-input) border border-sep bg-term px-3.5 py-3">
              <Text
                class="font-mono text-(length:--text-footnote) text-term-ink"
                testID="block-detail-command"
              >
                {commandText()}
              </Text>
            </View>
          </View>

          <View class="mt-3.5">
            <View class="mb-2 flex-row items-center gap-2">
              <Text class="text-(length:--text-caption) font-semibold text-ink-2">
                {t("blockDetail.sectionOutput")}
              </Text>
            </View>
            <If
              when={outputLines().length > 0}
              else={
                <View class="rounded-(--r-input) border border-sep bg-term px-3.5 py-3">
                  <Text
                    class="text-(length:--text-caption) text-term-ink-2"
                    testID="block-detail-output-empty"
                  >
                    {t("blockDetail.noOutput")}
                  </Text>
                </View>
              }
            >
              <View
                class="rounded-(--r-input) border border-sep bg-term px-3.5 py-3"
                testID="block-detail-output"
              >
                <Each of={outputLines()} key="index">
                  {(line, index) => (
                    <Text
                      class={`font-mono text-(length:--text-caption) ${failure() && index() === outputLines().length - 1 ? "text-term-danger" : "text-term-ink-2"}`}
                    >
                      {line()}
                    </Text>
                  )}
                </Each>
              </View>
            </If>
          </View>

          <View class="mt-3.5">
            <View class="mb-2 flex-row items-center gap-2">
              <Icon name="sparkles" size={14} tone="brand" />
              <Text class="text-(length:--text-caption) font-semibold text-ink-2">
                {t("blockDetail.sectionAi")}
              </Text>
              <View class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5">
                <Text class="text-(length:--text-micro) text-ink-3">
                  {t("ai.onlyThisBlock")}
                </Text>
              </View>
              <View class="flex-1" />
              <Button
                label={t("ai.regenerate")}
                icon="rerun"
                size="sm"
                compactTouch
                variant="ghost"
                busy={aiLoading()}
                disabled={aiUnavailable()}
                testID="block-detail-ai-regenerate"
                onPress={startExplain}
              />
            </View>
            <If
              when={aiExplain() !== null}
              else={
                <If
                  when={!aiUnavailable()}
                  else={
                    <View
                      class="flex-col gap-1 rounded-(--r-input) border border-sep bg-card px-3.5 py-3"
                      testID="block-detail-ai-hint"
                    >
                      <Text class="text-(length:--text-caption) text-ink-2">
                        {aiDisabled()
                          ? t("aiExplain.disabled")
                          : t("blocks.aiUnavailable")}
                      </Text>
                      <If when={!aiDisabled()}>
                        <Text class="text-(length:--text-micro) text-ink-3">
                          {t("ai.guideHint")}
                        </Text>
                      </If>
                    </View>
                  }
                >
                  <View
                    class="flex-col gap-1.5 rounded-(--r-input) border border-brand/35 bg-brand-tint px-3.5 py-3"
                    testID="block-detail-ai-pending"
                  >
                    <If when={aiLoading()}>
                      <Text
                        class="text-(length:--text-caption) text-ink-2"
                        testID="block-detail-ai-loading"
                      >
                        {t("ai.explainLoading")}
                      </Text>
                    </If>
                    <If when={!aiLoading() && aiErrorCode().length > 0}>
                      <Text
                        class="text-(length:--text-caption) text-danger-text"
                        testID="block-detail-ai-error"
                      >
                        {aiErrorMessage(aiErrorCode(), aiErrorStatus())}
                      </Text>
                    </If>
                    <If when={!aiLoading() && aiErrorCode().length === 0}>
                      <View class="flex-row items-center">
                        <Button
                          label={t("blockDetail.aiGenerate")}
                          icon="sparkles"
                          size="sm"
                          compactTouch
                          variant="secondary"
                          testID="block-detail-ai-generate"
                          onPress={startExplain}
                        />
                      </View>
                    </If>
                  </View>
                </If>
              }
            >
              <View
                class="flex-col gap-1.5 rounded-(--r-input) border border-brand/35 bg-brand-tint px-3.5 py-3"
                testID="block-detail-ai"
              >
                <Text
                  class="text-(length:--text-footnote) text-ink-1"
                  testID="block-detail-ai-text"
                >
                  {aiText()}
                </Text>
                <Text
                  class="text-(length:--text-micro) text-ink-3"
                  testID="block-detail-ai-source"
                >
                  {`${t("ai.onlyThisBlock")} · ${aiSource()}`}
                </Text>
              </View>
            </If>
          </View>

          <View class="mt-3.5">
            <View class="mb-2 flex-row items-center gap-2">
              <Text class="text-(length:--text-caption) font-semibold text-ink-2">
                {t("blockDetail.sectionAudit")}
              </Text>
            </View>
            <View
              class="rounded-(--r-input) border border-sep py-1"
              testID="block-detail-audit"
            >
              <Each of={timeline()} key={(item) => item.key}>
                {(item, index) => (
                  <View
                    class="flex-row items-center gap-2.5 px-3.5 py-[7px]"
                    testID={`block-detail-audit-${index()}`}
                  >
                    <Text
                      class="shrink-0 font-mono text-(length:--text-micro) text-ink-3"
                      testID={`block-detail-audit-time-${index()}`}
                    >
                      {clockTime(item().at)}
                    </Text>
                    <View class="size-1.5 shrink-0 rounded-full bg-ink-3" />
                    <Text class="flex-1 text-(length:--text-caption) text-ink-2">
                      {item().text}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </View>
          <If when={compact()}>
            <View class="h-2" />
          </If>
        </Scroll>
      </If>
    </View>
  );
}
