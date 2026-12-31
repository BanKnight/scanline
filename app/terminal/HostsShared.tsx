import { Text, View, type JSX } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import {
  formatHostAddress,
  relativeDay,
  type HostService,
  type VaultErrorCode,
} from "../vault/model";
import { Icon, type IconName } from "../ui/Icon";
import type { TerminalWorkspace } from "./workspace";

/** Localized message for every vault operation error code. */
export function hostErrorKey(error: VaultErrorCode): TranslationKey {
  switch (error) {
    case "passphrase":
      return "hosts.errorPassphrase";
    case "name":
      return "hosts.errorName";
    case "address":
      return "hosts.errorAddress";
    case "port":
      return "hosts.errorPort";
    case "group":
      return "hosts.errorGroup";
    case "username":
      return "hosts.errorUsername";
    case "services":
      return "hosts.errorServices";
    case "keyMissing":
      return "hosts.errorKeyMissing";
    case "nameTaken":
      return "hosts.errorNameTaken";
    case "referenced":
      return "hosts.errorReferenced";
    case "storage":
      return "hosts.errorStorage";
    case "notFound":
      return "hosts.errorNotFound";
    case "tunnelName":
      return "tunnel.validateName";
    case "tunnelKind":
      return "tunnel.validateKind";
    case "bindHost":
      return "tunnel.validateBindHost";
    case "bindPort":
      return "tunnel.validateBindPort";
    case "targetHost":
      return "tunnel.validateTargetHost";
    case "targetPort":
      return "tunnel.validateTargetPort";
    case "tunnelConflict":
      return "tunnel.ruleConflict";
    case "invalid":
    default:
      return "hosts.errorInvalid";
  }
}

export function hostChipKey(service: HostService): TranslationKey {
  switch (service) {
    case "terminal":
      return "hosts.chipSsh";
    case "sftp":
      return "hosts.chipSftp";
    case "tunnel":
      return "hosts.chipTunnel";
    case "rdp":
      return "hosts.chipRdp";
  }
}

export function serviceTitleKey(service: HostService): TranslationKey {
  switch (service) {
    case "terminal":
      return "hosts.serviceTerminal";
    case "sftp":
      return "hosts.serviceSftp";
    case "tunnel":
      return "hosts.serviceTunnel";
    case "rdp":
      return "hosts.serviceRdp";
  }
}

export function serviceDescKey(service: HostService): TranslationKey {
  switch (service) {
    case "terminal":
      return "hosts.serviceTerminalDesc";
    case "sftp":
      return "hosts.serviceSftpDesc";
    case "tunnel":
      return "hosts.serviceTunnelDesc";
    case "rdp":
      return "hosts.serviceRdpDesc";
  }
}

export function serviceIcon(service: HostService): IconName {
  switch (service) {
    case "terminal":
      return "terminal";
    case "sftp":
      return "folder";
    case "tunnel":
      return "tunnel";
    case "rdp":
      return "monitor";
  }
}

/** "Today 09:14" / "Yesterday 18:22" / "3 days ago" / "2026-09-12". */
export function lastConnectedLabel(
  timestamp: number | null,
  now: number,
): string {
  if (timestamp === null) return t("hosts.never");
  const day = relativeDay(timestamp, now);
  if (day.kind === "today") return t("hosts.today", { time: day.time });
  if (day.kind === "yesterday") {
    return t("hosts.yesterday", { time: day.time });
  }
  if (day.kind === "days") return t("hosts.daysAgo", { n: day.days });
  return `${day.date} ${day.time}`;
}

/** Host address `host:port` with IPv6 brackets (mono rows). */
export function hostAddressLabel(address: string, port: number): string {
  return formatHostAddress(address, port);
}

export interface HostsPushHeaderProps {
  /** Back target label (primary ink). */
  backLabel: string;
  title: string;
  /** testID prefix: `<prefix>-back` and `<prefix>-title`. */
  testID: string;
  onBack: () => void;
  /** Trailing actions (object menu). */
  children?: JSX.Element;
}

/** Desktop push header: back link, object title, trailing menu. */
export function HostsPushHeader(props: HostsPushHeaderProps) {
  return (
    <View class="h-[44px] shrink-0 flex-row items-center gap-2.5 border-b border-sep px-4">
      <View
        role="button"
        accessibilityLabel={props.backLabel}
        class="min-h-[32px] flex-row items-center gap-1 rounded-(--r-seg) py-1 pr-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none"
        testID={`${props.testID}-back`}
        onPress={() => props.onBack()}
      >
        <Icon name="chevron-left" size={16} tone="primary" />
        <Text class="text-(length:--text-subhead) font-semibold text-primary">
          {props.backLabel}
        </Text>
      </View>
      <Text
        class="min-w-0 flex-1 truncate text-(length:--text-callout) font-bold text-ink-title"
        testID={`${props.testID}-title`}
      >
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

export interface HostsPushProps {
  workspace: TerminalWorkspace;
}

export interface HostsCardProps {
  testID?: string;
  children?: JSX.Element;
}

/** Rounded card holding hairline-separated rows. */
export function HostsCard(props: HostsCardProps) {
  return (
    <View
      class="flex-col overflow-hidden rounded-(--r-input) border border-sep bg-card"
      testID={props.testID}
    >
      {props.children}
    </View>
  );
}

export interface HostsSectionLabelProps {
  label: string;
  testID?: string;
}

export function HostsSectionLabel(props: HostsSectionLabelProps) {
  return (
    <Text
      class="px-1 text-(length:--text-micro) font-semibold text-ink-3"
      testID={props.testID}
    >
      {props.label}
    </Text>
  );
}

/** Small read-only chip used for service types, counts and status. */
export interface HostsChipProps {
  label: string;
  tone?: "ink" | "primary";
  testID?: string;
}

export function HostsChip(props: HostsChipProps) {
  const primary = props.tone === "primary";
  return (
    <View
      class={`shrink-0 rounded-(--r-chip) border px-2 py-0.5 ${
        primary ? "border-primary bg-tint" : "border-sep bg-elevated"
      }`}
      testID={props.testID}
    >
      <Text
        class={`text-(length:--text-micro) ${
          primary ? "text-primary" : "text-ink-2"
        }`}
      >
        {props.label}
      </Text>
    </View>
  );
}
