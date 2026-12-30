import {
  computed,
  horizontalSizeClass,
  keymap,
  platform,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { chromeInsets, isMobilePlatform } from "../ui/platform";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { TextField } from "../ui/TextField";
import { clockTime, isWideMatchPattern, relativeHitLabel, type TrustScope } from "./trust";
import { originKey, scopeKey } from "./trustText";
import { sanitizeInlineText } from "./safeText";
import type {
  TerminalWorkspace,
  TrustRuleError,
  TrustRuleResult,
} from "./workspace";

export interface TrustRulesProps {
  workspace: TerminalWorkspace;
}

interface RuleDraft {
  id: string | null;
  pattern: string;
  scope: TrustScope;
}

function errorKey(error: TrustRuleError) {
  switch (error) {
    case "empty":
      return "rules.errorEmpty" as const;
    case "too-long":
      return "rules.errorTooLong" as const;
    case "unsafe":
      return "rules.errorUnsafe" as const;
    case "invalid":
      return "rules.errorInvalid" as const;
    case "limit":
      return "rules.errorLimit" as const;
    case "duplicate":
      return "rules.errorDuplicate" as const;
    default:
      return "rules.errorMissing" as const;
  }
}

function hitLabel(rule: { lastHitAt: number | null }, now: number): string {
  if (rule.lastHitAt === null) return t("rules.neverHit");
  const label = relativeHitLabel(rule.lastHitAt, now);
  if (label.kind === "today") {
    return t("rules.lastHitToday", { time: label.time });
  }
  if (label.kind === "yesterday") return t("rules.lastHitYesterday");
  if (label.kind === "days") return t("rules.lastHitDays", { days: label.days });
  return t("rules.lastHitDate", { date: label.date });
}

/**
 * Trust rules push view (M4 feature 20, `trust-rules.html`): allowlist
 * rules with scope, origin and last hit, sorted by most recent hit; rules
 * can be added, edited and deleted (deleting restores approval); wide-match
 * patterns are flagged; each rule links to its hit records in the audit log.
 */
export function TrustRules(props: TrustRulesProps) {
  const workspace = props.workspace;
  const compact = computed(() => horizontalSizeClass() === "compact");
  const mobile = isMobilePlatform();
  const web = platform.os === "web";
  const rules = computed(() => workspace.trustRules());
  const draft = signal<RuleDraft | null>(null);
  const error = signal<TrustRuleError | "">("");
  const hitsOpen = signal(false);

  const sorted = computed(() => {
    const now = Date.now();
    return rules()
      .map((rule, index) => ({ rule, index, hit: hitLabel(rule, now) }))
      .sort((a, b) => {
        const left = a.rule.lastHitAt ?? -1;
        const right = b.rule.lastHitAt ?? -1;
        if (left !== right) return right - left;
        return a.index - b.index;
      });
  });
  const countLabel = computed(() => t("rules.count", { count: rules().length }));
  const editingRule = computed(() => {
    const current = draft();
    if (current === null || current.id === null) return null;
    return rules().find((rule) => rule.id === current.id) ?? null;
  });
  const draftWide = computed(() => {
    const current = draft();
    if (current === null) return false;
    return current.pattern.trim().length > 0 && isWideMatchPattern(current.pattern.trim());
  });
  const hitEvents = computed(() => {
    const current = draft();
    if (current === null || current.id === null) return [];
    workspace.auditEvents();
    return workspace.ruleHitEvents(current.id);
  });

  function startNew() {
    error.set("");
    hitsOpen.set(false);
    draft.set({ id: null, pattern: "", scope: "global" });
  }

  function startEdit(id: string) {
    const rule = rules().find((item) => item.id === id);
    if (rule === undefined) return;
    error.set("");
    hitsOpen.set(false);
    draft.set({ id: rule.id, pattern: rule.pattern, scope: rule.scope });
  }

  function cancelEdit() {
    error.set("");
    hitsOpen.set(false);
    draft.set(null);
  }

  function updatePattern(value: string) {
    const current = draft();
    if (current === null) return;
    draft.set({ ...current, pattern: value });
    if (error() !== "") error.set("");
  }

  function updateScope(scope: TrustScope) {
    const current = draft();
    if (current === null) return;
    draft.set({ ...current, scope });
  }

  function save() {
    const current = draft();
    if (current === null) return;
    const result: TrustRuleResult =
      current.id === null
        ? workspace.addTrustRule(current.pattern, current.scope)
        : workspace.updateTrustRule(current.id, current.pattern, current.scope);
    if (!result.ok) {
      error.set(result.error);
      return;
    }
    error.set("");
    draft.set(null);
  }

  function remove(id: string) {
    workspace.removeTrustRule(id);
    if (draft()?.id === id) {
      draft.set(null);
      hitsOpen.set(false);
    }
    error.set("");
  }

  keymap.bind(
    "escape",
    () => {
      if (draft() !== null) {
        cancelEdit();
        return;
      }
      workspace.closeTrustRules();
    },
    { when: "always", overFocused: true },
  );

  return (
    <View
      class="absolute right-0 flex-col bg-base"
      style={{ zIndex: 15, ...chromeInsets(), ...(mobile ? { top: 0 } : {}) }}
      testID="trust-rules-view"
    >
      <View class={`${mobile ? "h-(--appbar-h)" : "h-[44px]"} shrink-0 flex-row items-center gap-2.5 border-b border-sep px-4`}>
        <View
          role="button"
          accessibilityLabel={t("rules.back")}
          class={`flex-row items-center gap-1 rounded-(--r-seg) py-1 pr-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none ${compact() ? "min-h-[44px]" : ""}`}
          testID="trust-rules-back"
          onPress={() => workspace.closeTrustRules()}
        >
          <Icon name="chevron-left" size={16} tone="primary" />
          <Text class="text-(length:--text-subhead) font-semibold text-primary">
            {t("rules.back")}
          </Text>
        </View>
        <Text
          class="text-(length:--text-callout) font-bold text-ink-title"
          testID="trust-rules-title"
        >
          {t("rules.title")}
        </Text>
        <View class="flex-1" />
        <Menu
          trigger={
            <MenuIconTrigger
              icon="ellipsis"
              label={t("rules.menu")}
              controlSize="md"
              testID="trust-rules-menu"
            />
          }
          placement="bottom"
          align="end"
        >
          <MenuItem
            icon="export"
            label={t("rules.export")}
            testID="trust-rules-export"
            onSelect={() => workspace.exportRules()}
          />
          <MenuSeparator />
          <MenuItem
            icon="rerun"
            label={t("rules.restore")}
            disabled={rules().length === 0}
            testID="trust-rules-restore"
            onSelect={() => {
              workspace.restoreDefaultRules();
              cancelEdit();
            }}
          />
        </Menu>
      </View>
      <Scroll
        class="flex-1 min-h-0"
        contentClass="flex-col px-4 pb-4"
        testID="trust-rules-body"
      >
        <View class="mt-3.5 rounded-(--r-input) border border-brand/35 bg-brand-tint px-3.5 py-2.5">
          <Text class="text-(length:--text-footnote) text-ink-1">
            {t("rules.guide")}
          </Text>
        </View>

        <If when={workspace.trustStorageFailed()}>
          <View
            class="mt-2 rounded-(--r-input) border border-warning/35 bg-warning/10 px-3.5 py-2.5"
            testID="trust-rules-storage-warning"
          >
            <Text class="text-(length:--text-footnote) text-warning-text">
              {t("rules.storageFailed")}
            </Text>
          </View>
        </If>

        <If when={web}>
          <View
            class="mt-2 rounded-(--r-input) border border-sep bg-card px-3.5 py-2.5"
            testID="trust-rules-web-note"
          >
            <Text class="text-(length:--text-footnote) text-ink-2">
              {t("rules.webStorageNote")}
            </Text>
          </View>
        </If>

        <If when={draft()}>
          {(current) => (
            <View
              class="mt-3.5 flex-col gap-2 rounded-(--r-input) border border-sep-strong bg-elevated p-3.5"
              testID="trust-rule-editor"
            >
              <Text
                class="text-(length:--text-footnote) font-semibold text-ink-2"
                testID="trust-rule-editor-title"
              >
                {current().id === null ? t("rules.newTitle") : t("rules.editTitle")}
              </Text>
              <Text class="text-(length:--text-caption) text-ink-3">
                {t("rules.addHint")}
              </Text>
              <TextField
                value={current().pattern}
                placeholder={t("rules.patternPlaceholder")}
                accessibilityLabel={t("rules.pattern")}
                autoFocus
                maxLength={200}
                onChange={updatePattern}
                onSubmit={save}
                testID="trust-rule-input"
              />
              <View class="flex-row items-center gap-2">
                <Text class="text-(length:--text-caption) text-ink-2">
                  {t("rules.scope")}
                </Text>
                <Button
                  label={t("rules.scopeGlobal")}
                  size="sm"
                  compactTouch
                  variant={current().scope === "global" ? "primary" : "secondary"}
                  selected={current().scope === "global"}
                  testID="trust-rule-scope-global"
                  onPress={() => updateScope("global")}
                />
                <Button
                  label={t("rules.scopeTerminal")}
                  size="sm"
                  compactTouch
                  variant={
                    current().scope === "terminal" ? "primary" : "secondary"
                  }
                  selected={current().scope === "terminal"}
                  testID="trust-rule-scope-terminal"
                  onPress={() => updateScope("terminal")}
                />
              </View>
              <If when={draftWide()}>
                <View class="flex-row items-center gap-1.5">
                  <Icon name="warning" size={14} tone="warning-text" />
                  <Text
                    class="flex-1 text-(length:--text-caption) text-warning-text"
                    testID="trust-rule-wide-warning"
                  >
                    {t("rules.wideMatch")}
                  </Text>
                </View>
              </If>
              <If when={error() !== ""}>
                <Text
                  class="text-(length:--text-caption) text-danger-text"
                  testID="trust-rule-error"
                >
                  {t(errorKey(error() as TrustRuleError))}
                </Text>
              </If>
              <View class="flex-row flex-wrap items-center gap-2 pt-0.5">
                <Button
                  label={t("rules.save")}
                  icon="check"
                  size="sm"
                  compactTouch
                  variant="primary"
                  testID="trust-rule-save"
                  onPress={save}
                />
                <Button
                  label={t("rules.cancel")}
                  size="sm"
                  compactTouch
                  variant="secondary"
                  testID="trust-rule-cancel"
                  onPress={cancelEdit}
                />
                <View class="flex-1" />
                <If when={current().id !== null}>
                  <Button
                    label={t("rules.delete")}
                    icon="close"
                    size="sm"
                    compactTouch
                    variant="ghost"
                    testID="trust-rule-delete"
                    onPress={() => {
                      const id = current().id;
                      if (id !== null) remove(id);
                    }}
                  />
                </If>
              </View>
              <If when={current().id !== null && editingRule() !== null}>
                <View
                  class="mt-1 flex-col gap-1 border-t border-sep pt-2"
                  testID="trust-rule-hits"
                >
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1 text-(length:--text-caption) font-semibold text-ink-2">
                      {t("rules.hitsTitle")}
                    </Text>
                    <Button
                      label={hitsOpen() ? t("rules.cancel") : t("rules.hitsTitle")}
                      size="sm"
                      compactTouch
                      variant="ghost"
                      testID="trust-rule-hits-toggle"
                      onPress={() => hitsOpen.update((open) => !open)}
                    />
                  </View>
                  <If when={hitsOpen()}>
                    <If
                      when={hitEvents().length > 0}
                      else={
                        <Text
                          class="text-(length:--text-caption) text-ink-3"
                          testID="trust-rule-hits-empty"
                        >
                          {t("rules.hitsEmpty")}
                        </Text>
                      }
                    >
                      <Each of={hitEvents()} key={(event) => event.id}>
                        {(event) => (
                          <View
                            class="flex-row items-center gap-2 py-1"
                            testID={`trust-rule-hit-${event().id}`}
                          >
                            <Text class="font-mono text-(length:--text-caption) text-ink-3">
                              {clockTime(event().at)}
                            </Text>
                            <Text
                              class="flex-1 truncate text-(length:--text-caption) text-ink-1"
                              style={{ minWidth: 0 }}
                            >
                              {event().actor !== undefined
                                ? t("rules.hitsDecision", {
                                    actor: sanitizeInlineText(event().actor ?? ""),
                                  })
                                : t("rules.hitsTitle")}
                            </Text>
                            <If when={event().blockId !== null}>
                              <Text class="shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums">
                                {t("rules.hitsBlock", { id: event().blockId ?? 0 })}
                              </Text>
                            </If>
                          </View>
                        )}
                      </Each>
                    </If>
                  </If>
                </View>
              </If>
            </View>
          )}
        </If>

        <View class="mt-3.5">
          <View class="mb-2 flex-row items-center gap-2">
            <Text class="text-(length:--text-caption) font-semibold text-ink-2">
              {t("rules.section")}
            </Text>
            <View class="rounded-(--r-chip) border border-sep bg-card px-2 py-0.5">
              <Text
                class="text-(length:--text-micro) text-ink-3 tabular-nums"
                testID="trust-rules-count"
              >
                {countLabel()}
              </Text>
            </View>
            <View class="flex-1" />
            <Text class="text-(length:--text-caption) text-ink-3">
              {t("rules.sortRecent")}
            </Text>
          </View>
          <View
            class="overflow-hidden rounded-(--r-card) border border-sep bg-card"
            testID="trust-rules-list"
          >
            <If
              when={sorted().length > 0}
              else={
                <View class="items-center px-4 py-6" testID="trust-rules-empty">
                  <Text class="text-center text-(length:--text-caption) text-ink-3">
                    {t("rules.empty")}
                  </Text>
                </View>
              }
            >
              <Each of={sorted()} key={(entry) => entry.rule.id}>
                {(entry) => {
                  const rule = computed(() => entry().rule);
                  const wide = computed(() => isWideMatchPattern(rule().pattern));
                  return (
                    <View class="flex-col">
                      <View
                        role="button"
                        accessibilityLabel={rule().pattern}
                        class={`flex-row items-center gap-2.5 px-3.5 py-2 ${wide() ? "bg-danger/10" : "bg-transparent hover:bg-tint active:bg-fill-search"} transition-colors duration-[120ms] motion-reduce:transition-none`}
                        testID={`trust-rule-row-${rule().id}`}
                        onPress={() => startEdit(rule().id)}
                      >
                        <View class="flex-1 flex-col gap-0.5" style={{ minWidth: 0 }}>
                          <Text
                            class={`font-mono text-(length:--text-footnote) font-semibold ${wide() ? "text-danger-text" : "text-ink-1"}`}
                            testID={`trust-rule-pattern-${rule().id}`}
                          >
                            {rule().pattern}
                          </Text>
                          <Text
                            class={`text-(length:--text-caption) ${wide() ? "text-danger-text" : "text-ink-3"}`}
                            testID={`trust-rule-meta-${rule().id}`}
                          >
                            {wide()
                              ? t("rules.wideMatch")
                              : t("rules.meta", {
                                  scope: t(scopeKey(rule().scope)),
                                  origin: t(originKey(rule().origin)),
                                })}
                          </Text>
                        </View>
                        <If when={wide()}>
                          <View
                            class="rounded-(--r-chip) bg-danger/15 px-2 py-0.5"
                            testID={`trust-rule-warn-${rule().id}`}
                          >
                            <Text class="text-(length:--text-micro) font-semibold text-danger-text">
                              {t("rules.warningChip")}
                            </Text>
                          </View>
                        </If>
                        <If when={!wide()}>
                          <View class="rounded-(--r-chip) border border-sep bg-base px-2 py-0.5">
                            <Text
                              class="text-(length:--text-micro) text-ink-3"
                              testID={`trust-rule-hit-${rule().id}`}
                            >
                              {entry().hit}
                            </Text>
                          </View>
                        </If>
                        <Icon name="chevron-right" size={14} tone="chevron" />
                      </View>
                      <View class="ml-3.5 h-px bg-sep-row" />
                    </View>
                  );
                }}
              </Each>
            </If>
          </View>
          <View class="mt-3.5 overflow-hidden rounded-(--r-card) border border-sep bg-card">
            <View
              role="button"
              accessibilityLabel={t("rules.add")}
              class={`flex-row items-center gap-2.5 px-3.5 py-2.5 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none ${compact() ? "min-h-[44px]" : ""}`}
              testID="trust-rule-add"
              onPress={startNew}
            >
              <Icon name="plus" size={15} tone="primary" />
              <View class="flex-1 flex-col" style={{ minWidth: 0 }}>
                <Text class="text-(length:--text-footnote) font-semibold text-primary">
                  {t("rules.add")}
                </Text>
                <Text class="text-(length:--text-caption) text-ink-3">
                  {t("rules.addHint")}
                </Text>
              </View>
              <Icon name="chevron-right" size={14} tone="chevron" />
            </View>
          </View>
        </View>
        <If when={compact()}>
          <View class="h-2" />
        </If>
      </Scroll>
    </View>
  );
}
