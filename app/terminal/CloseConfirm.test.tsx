import { expect, test } from "nsh/test";
import type { TerminalRef } from "nsh/base";

import type { HostConnector } from "./hostConnect";
import { allPanels, groupCount } from "./layout";
import type { CommandBlock } from "./blocks";
import { TerminalSession } from "./session";
import { FakeSftpHost } from "./SftpFake";
import { open } from "./testSupport";
import type { TerminalTransport } from "./transport";
import type { VaultPersistence } from "../vault/store";
import { TerminalWorkspace } from "./workspace";

const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeRef(): TerminalRef {
  return {
    node: {
      focus() {},
      blur() {},
      clearSelection() {},
      selectAll() {},
      measure: () => Promise.resolve(null),
      reveal() {},
      animateLayout() {},
    },
    write() {},
    reset() {},
    text: () => Promise.resolve(""),
    focus() {},
    clearInput() {},
  };
}

function runningBlock(command: string): string {
  return `printf '${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n${mark("133;C")}'`;
}

function localWorkspace(): TerminalWorkspace {
  return new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
}

async function waitRunning(workspace: TerminalWorkspace, panel = "terminal") {
  const session = workspace.sessionFor(panel);
  if (session === undefined) throw new Error("missing session");
  session.attach(panel, fakeRef());
  const started = Date.now();
  while (session.status() !== "running") {
    if (Date.now() - started > 5000) {
      throw new Error(`shell did not start: ${session.status()}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
  // Let bash finish its startup output; synthetic OSC 133 is sent after.
  await new Promise<void>((resolve) => setTimeout(resolve, 150));
  return session;
}

async function waitBlocks(
  session: { recentBlocks(limit?: number): CommandBlock[] },
  predicate: (blocks: CommandBlock[]) => boolean,
  timeout = 8000,
): Promise<CommandBlock[]> {
  const started = Date.now();
  for (;;) {
    const blocks = session.recentBlocks(10);
    if (predicate(blocks)) return blocks;
    if (Date.now() - started > timeout) {
      throw new Error(`blocks condition not reached: ${JSON.stringify(blocks)}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
}

function fakeTransport(remote: boolean): TerminalTransport {
  return {
    spawn: () => 1234,
    ...(remote
      ? { startRemote: async () => 0 }
      : {}),
    nextOutput: () => new Promise<Uint8Array>(() => {}),
    waitExit: () => new Promise<number | null>(() => {}),
    write: () => {},
    resize: () => {},
    close: () => {},
    invalidateForegroundCache: () => {},
    shellInForeground: () => remote ? false : true,
  };
}

test("idle terminals close immediately; busy ones confirm and keep running on deny", async () => {
  const workspace = localWorkspace();
  try {
    const session = await waitRunning(workspace);
    expect(session.closeActivity()).toBe(null);
    workspace.newTab();
    await waitRunning(workspace, "terminal-2");
    expect(allPanels(workspace.layout()!).length).toBe(2);

    // An idle tab closes directly without any confirmation.
    workspace.closePanel("terminal-2");
    expect(workspace.closeConfirmRequest()).toBe(null);
    expect(allPanels(workspace.layout()!)).toEqual(["terminal"]);

    // A running block (synthetic OSC 133) blocks closing: the confirmation
    // opens with a sanitized command and the session stays alive.
    session.updateTitle("Build log");
    session.send(`${runningBlock("sleep 30")}${NL}`);
    const active = await waitBlocks(
      session,
      (list) =>
        list.length > 0 &&
        list[list.length - 1]!.command === "sleep 30" &&
        list[list.length - 1]!.state === "running",
    );
    expect(active.length).toBeGreaterThan(0);
    workspace.closePanel("terminal");
    const request = workspace.closeConfirmRequest();
    expect(request).not.toBe(null);
    expect(request?.panelId).toBe("terminal");
    expect(request?.sessionId).toBe(session.id);
    expect(request?.sessionLabel).toBe("Build log");
    expect(request?.reason).toBe("running");
    expect(request?.command).toBe("sleep 30");
    expect(allPanels(workspace.layout()!)).toEqual(["terminal"]);
    expect(workspace.sessionFor("terminal")).toBe(session);

    // While the confirmation owns the screen, navigation and creation refuse.
    expect(workspace.newTab()).toBe(null);
    expect(workspace.split(undefined, "right", false)).toBe(undefined);
    expect(allPanels(workspace.layout()!).length).toBe(1);
    workspace.openPalette();
    expect(workspace.paletteOpen()).toBe(false);
    workspace.openSearch();
    expect(workspace.searchPanel()).toBe("");
    expect(workspace.pasteConfirmPanel()).toBe("");
    expect(workspace.sendTouchKey("x")).toBe(false);

    // Deny (Esc/back) closes only the overlay and keeps the session.
    expect(workspace.resolveCloseConfirm("deny")).toBe(true);
    expect(workspace.closeConfirmRequest()).toBe(null);
    expect(workspace.sessionFor("terminal")).toBe(session);

    // Re-open and allow: the last panel is replaced by a fresh session.
    workspace.closePanel("terminal");
    expect(workspace.closeConfirmRequest()).not.toBe(null);
    expect(workspace.resolveCloseConfirm("allow")).toBe(true);
    expect(workspace.closeConfirmRequest()).toBe(null);
    const panels = allPanels(workspace.layout()!);
    expect(panels.length).toBe(1);
    const fresh = workspace.sessionFor(panels[0]!);
    expect(fresh).not.toBe(session);
  } finally {
    workspace.dispose();
  }
});

test("a foreground child process asks before closing and back cancels", async () => {
  const workspace = localWorkspace();
  try {
    const session = await waitRunning(workspace);
    session.send(`sleep 3${NL}`);
    // Wait until the shell hands the foreground to sleep.
    const started = Date.now();
    while (session.closeActivity() !== "foreground") {
      if (Date.now() - started > 5000) {
        throw new Error(`sleep never took the foreground: ${session.closeActivity()}`);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    }
    workspace.closePane("terminal");
    const request = workspace.closeConfirmRequest();
    expect(request?.reason).toBe("foreground");
    // Android back dismisses the confirmation instead of exiting.
    expect(workspace.handleBack()).toBe(true);
    expect(workspace.closeConfirmRequest()).toBe(null);
    expect(workspace.sessionFor("terminal")).toBe(session);
  } finally {
    workspace.dispose();
  }
});

test("reported working program status asks before closing", async () => {
  const workspace = localWorkspace();
  try {
    const session = await waitRunning(workspace);
    session.reportProtocol({ kind: "status", status: "working", action: "Thinking" });
    expect(session.closeActivity()).toBe("working");
    workspace.closePanel("terminal");
    const request = workspace.closeConfirmRequest();
    expect(request?.reason).toBe("working");
    expect(request?.command).toBe("");
    expect(request?.commandTruncated).toBe(false);
    // Untitled sessions fall back to the plain localized label rather than
    // repeating "Terminal: Terminal".
    expect(request?.sessionLabel).toBe("");
    workspace.dismissCloseConfirm();
    expect(workspace.closeConfirmRequest()).toBe(null);

    session.reportProtocol({ kind: "status", status: "waiting-on-user", action: "" });
    expect(session.closeActivity()).toBe("waiting");
    workspace.closePanel("terminal");
    expect(workspace.closeConfirmRequest()?.reason).toBe("waiting");
    workspace.dismissCloseConfirm();

    session.reportProtocol({ kind: "status", status: "idle", action: "" });
    workspace.closePanel("terminal");
    expect(workspace.closeConfirmRequest()).toBe(null);
  } finally {
    workspace.dispose();
  }
});

test("a long running command is clipped with an explicit ellipsis flag", async () => {
  const workspace = localWorkspace();
  try {
    const session = await waitRunning(workspace);
    const long = "echo " + "a".repeat(200);
    session.send(`${runningBlock(long)}${NL}`);
    await waitBlocks(
      session,
      (list) =>
        list.length > 0 &&
        list[list.length - 1]!.command === long &&
        list[list.length - 1]!.state === "running",
    );
    workspace.closePanel("terminal");
    const request = workspace.closeConfirmRequest();
    expect(request?.command.length).toBe(120);
    expect(request?.commandTruncated).toBe(true);
  } finally {
    workspace.dispose();
  }
});

test("merged panes and remote transports do not raise a false confirmation", async () => {
  // A mirrored split shares one session across two panes: closing one pane
  // merges tabs and never destroys the session, so no confirmation appears.
  const workspace = localWorkspace();
  try {
    const session = await waitRunning(workspace);
    session.send(`${runningBlock("sleep 30")}${NL}`);
    await waitBlocks(
      session,
      (list) =>
        list.length > 0 && list[list.length - 1]!.state === "running",
    );
    workspace.split("terminal", "right", true);
    expect(allPanels(workspace.layout()!).length).toBe(2);
    // Closing either mirrored pane merges its tab into the neighbor group;
    // both tabs survive and still show the same session, no confirmation.
    workspace.closePane("terminal");
    expect(workspace.closeConfirmRequest()).toBe(null);
    expect(groupCount(workspace.layout()!)).toBe(1);
    const remaining = allPanels(workspace.layout()!);
    expect(remaining.length).toBe(2);
    expect(workspace.sessionFor(remaining[0]!)).toBe(session);
    expect(workspace.sessionFor(remaining[1]!)).toBe(session);
  } finally {
    workspace.dispose();
  }

  // Remote transports cannot answer the kernel foreground query; an idle
  // remote session closes without prompting, while a running block still
  // asks. Synthetic sessions with no pid (test doubles) behave like remote.
  const remote = new TerminalSession("r1", {}, fakeTransport(true));
  remote.attach("r1", fakeRef());
  const startedRemote = Date.now();
  while (remote.status() !== "running") {
    if (Date.now() - startedRemote > 3000) {
      throw new Error(`remote session did not start: ${remote.status()}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  expect(remote.closeActivity()).toBe(null);
  remote.dispose();

  const local = new TerminalSession("l1", {}, fakeTransport(false));
  local.status.set("running");
  local.pid.set(0);
  // No pid and no foreground query: treated as idle unless work is reported.
  expect(local.closeActivity()).toBe(null);
  local.reportProtocol({ kind: "status", status: "working", action: "x" });
  expect(local.closeActivity()).toBe("working");
  local.dispose();
});

test("approved extension session close is not asked again by the local confirmation", async () => {
  const workspace = localWorkspace();
  try {
    workspace.plugins.kernel.syncOwners([
      { id: "core", trusted: true },
      { id: "demo" },
    ]);
    const session = await waitRunning(workspace);
    workspace.plugins.authorization.allow("demo", "sessions.read");
    workspace.plugins.authorization.allow("demo", "sessions.write", "workspace");
    workspace.plugins.authorization.allow(
      "demo",
      "sessions.write",
      `session:${session.id}`,
    );
    session.send(`${runningBlock("sleep 30")}${NL}`);
    await waitBlocks(
      session,
      (list) =>
        list.length > 0 && list[list.length - 1]!.state === "running",
    );
    expect(workspace.plugins.api.sessions.close("demo", session.id, "busy")).toBe(
      "pending",
    );
    expect(workspace.resolveSessionClose("allow")).toBe(true);
    expect(workspace.sessionCloseRequest()).toBe(null);
    expect(workspace.closeConfirmRequest()).toBe(null);
    expect(workspace.sessionFor("terminal")).not.toBe(session);
  } finally {
    workspace.dispose();
  }
});

test("forget and dispose clear a pending close confirmation", async () => {
  const workspace = localWorkspace();
  try {
    const session = await waitRunning(workspace);
    session.reportProtocol({ kind: "status", status: "working", action: "x" });
    workspace.closePanel("terminal");
    expect(workspace.closeConfirmRequest()).not.toBe(null);
    workspace.handlePanelRemove("terminal");
    expect(workspace.closeConfirmRequest()).toBe(null);
    // Idempotent: a second removal report changes nothing.
    workspace.handlePanelRemove("terminal");
    expect(workspace.closeConfirmRequest()).toBe(null);
  } finally {
    workspace.dispose();
  }

  const other = localWorkspace();
  const otherSession = await waitRunning(other);
  otherSession.reportProtocol({ kind: "status", status: "working", action: "x" });
  other.closePanel("terminal");
  expect(other.closeConfirmRequest()).not.toBe(null);
  other.dispose();
  expect(other.closeConfirmRequest()).toBe(null);
});

const STORED_KEY = `SHA256:${"A".repeat(43)}`;

class LayerConnector extends FakeSftpHost implements HostConnector {
  async connect() {
    return { algorithm: "ssh-ed25519", fingerprint: STORED_KEY };
  }
  async decideHostKey(accept: boolean): Promise<boolean> {
    return accept;
  }
  async authenticateKey(): Promise<void> {}
  async authenticatePassword(
    _username: string,
    password: string,
  ): Promise<void> {
    if (password !== "s3cret") throw new Error("ssh auth: password rejected");
  }
  async authenticateAgent(): Promise<void> {}
  transport(): TerminalTransport {
    return fakeTransport(false);
  }
  async startForward(
    id: string,
    _kind: string,
    bindHost: string,
    bindPort: number,
  ): Promise<string> {
    return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
  }
  async stopForward(): Promise<void> {}
  forwardStats(): string {
    return "[]";
  }
  close(): void {
    this.closeSftp();
  }
}

function layerPersistence(): VaultPersistence {
  const files = new Map<string, string>([
    [
      "vault.json",
      JSON.stringify({
        version: 1,
        hosts: [
          {
            id: "h-layer",
            name: "bastion",
            group: "Test",
            protocol: "ssh",
            address: "203.0.113.20",
            port: 2222,
            username: "deploy",
            auth: "password",
            keyId: "",
            identityId: "",
            services: ["terminal", "tunnel", "sftp"],
            lastConnectedAt: null,
            createdAt: 1000,
            updatedAt: 1000,
          },
        ],
        keys: [],
        identities: [],
        knownHosts: [
          {
            address: "203.0.113.20",
            port: 2222,
            algorithm: "ssh-ed25519",
            fingerprint: STORED_KEY,
            addedAt: 1000,
            updatedAt: 1000,
            previousFingerprint: "",
          },
        ],
        agentKeys: [],
        tunnelRules: [],
      }),
    ],
  ]);
  return {
    read: async (name) => files.get(name) ?? null,
    write: async (name, content) => {
      files.set(name, content);
      return null;
    },
  };
}

function layerWorkspace(): TerminalWorkspace {
  return new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    vaultPersistence: layerPersistence(),
    hostConnector: () => new LayerConnector(),
  });
}

async function waitUntilValue<T>(
  check: () => T | undefined,
  message: string,
  timeout = 5000,
): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = check();
    if (value !== undefined) return value;
    if (Date.now() - started > timeout) throw new Error(message);
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
}

async function waitUntil(check: () => boolean, message: string, timeout = 5000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error(message);
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
}

async function connectHost(
  workspace: TerminalWorkspace,
  kind: "tunnel" | "sftp",
): Promise<void> {
  await waitUntil(() => workspace.vault.ready(), "vault never became ready");
  const connect =
    kind === "tunnel"
      ? workspace.connectHostTunnel("h-layer")
      : workspace.connectHostSftp("h-layer");
  await waitUntil(
    () => workspace.hostCredentialRequest() !== null,
    "credential prompt never appeared",
  );
  expect(workspace.resolveHostCredential("s3cret")).toBe(true);
  await connect;
}

test("opening the close confirmation dismisses tunnel forms and SFTP conflicts above the pane", async () => {
  // Tunnel rule form: it sits above the confirmation (zIndex 22), so opening
  // the confirmation closes it instead of stacking two modal surfaces.
  const tunnelWorkspace = layerWorkspace();
  try {
    const session = await waitRunning(tunnelWorkspace);
    session.send(`${runningBlock("sleep 30")}${NL}`);
    await waitBlocks(
      session,
      (list) => list.length > 0 && list[list.length - 1]!.state === "running",
    );
    await connectHost(tunnelWorkspace, "tunnel");
    const tunnel = await waitUntilValue(
      () => tunnelWorkspace.activeTunnel() ?? undefined,
      "tunnel never opened",
    );
    await waitUntilValue(
      () => (tunnel.status() === "connected" ? tunnel : undefined),
      "tunnel never connected",
    );
    tunnel.openRuleForm();
    expect(tunnel.formOpen()).toBe(true);
    tunnelWorkspace.closePanel("terminal");
    expect(tunnel.formOpen()).toBe(false);
    expect(tunnelWorkspace.closeConfirmRequest()?.panelId).toBe("terminal");
    expect(tunnelWorkspace.closeConfirmRequest()?.reason).toBe("running");
  } finally {
    tunnelWorkspace.dispose();
  }

  // SFTP same-name conflict: dismissing the confirmation state also resolves
  // the conflict as skip so only the confirmation remains on screen.
  const sftpWorkspace = layerWorkspace();
  try {
    const session = await waitRunning(sftpWorkspace);
    session.send(`${runningBlock("sleep 30")}${NL}`);
    await waitBlocks(
      session,
      (list) => list.length > 0 && list[list.length - 1]!.state === "running",
    );
    await connectHost(sftpWorkspace, "sftp");
    const sftp = await waitUntilValue(
      () => sftpWorkspace.activeSftp() ?? undefined,
      "sftp never opened",
    );
    await waitUntilValue(
      () => (sftp.status() === "connected" ? sftp : undefined),
      "sftp never connected",
    );
    // notes.txt already exists in the fake server's default tree.
    await sftp.enqueueUploads(
      [{ name: "notes.txt", file: new File(["hello"], "notes.txt") }],
      "/home/deploy",
    );
    await waitUntilValue(
      () => sftp.conflict() ?? undefined,
      "sftp conflict never appeared",
    );
    sftpWorkspace.closePanel("terminal");
    expect(sftpWorkspace.closeConfirmRequest()?.panelId).toBe("terminal");
    await waitUntilValue(
      () => (sftp.conflict() === null ? true : undefined),
      "sftp conflict never dismissed",
    );
  } finally {
    sftpWorkspace.dispose();
  }
});

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID_ZH = {
  platform: "android" as const,
  locale: "zh-CN",
  localeSettings: { languages: ["zh-CN"] },
};

test("close confirmation overlay shows localized copy and fits a compact window", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  await app.wait(300);

  // Set the session title from inside the running command (the shell's own
  // prompt title would override an OSC 0 sent before the prompt returns) and
  // run a long command so the overlay shows the title line and the explicit
  // ellipsis on a clipped command preview.
  // The shell's prompt integration resets the title on every prompt, so set
  // it after the prompt returns, then feed a synthetic running block whose
  // single-quoted command avoids escapes (runningBlock wraps it in quotes).
  await app.type(
    "id:terminal",
    `PS1='scanline$ '; PROMPT_COMMAND=; printf '\\033]0;Build log\\007'${NL}`,
  );
  await app.wait(300);
  const longCommand = "echo " + "a".repeat(150);
  await app.type("id:terminal", `${runningBlock(longCommand)}${NL}`);
  await app.wait(400);

  let opened = false;
  for (let attempt = 0; attempt < 20 && !opened; attempt += 1) {
    await app.keyboard.press("mod+w");
    opened = app.shows("id:close-confirm-overlay");
    if (!opened) await app.wait(100);
  }
  expect(opened).toBe(true);
  expect(app.texts("id:close-confirm-title").join("")).toContain(
    "关闭正在运行的终端？",
  );
  expect(app.texts("id:close-confirm-target").join("")).toContain("终端：Build log");
  const dialog = app.accessibility("id:close-confirm-card");
  expect(dialog?.role).toBe("alertdialog");
  expect(dialog?.label).toContain("关闭正在运行的终端？");
  expect(dialog?.description).toContain("命令仍在运行");
  expect(app.texts("id:close-confirm-command-label").join("")).toBe(
    "正在运行的命令",
  );
  const shownCommand = app.texts("id:close-confirm-command").join("");
  expect(shownCommand.length).toBe(121);
  expect(shownCommand.endsWith("…")).toBe(true);
  expect(shownCommand.startsWith("echo aaa")).toBe(true);
  expect(app.texts("id:close-confirm-warning").join("")).toContain(
    "命令仍在运行",
  );
  expect(app.texts("id:close-confirm-approve").join("")).toContain("仍然关闭");
  expect(app.texts("id:close-confirm-deny").join("")).toContain("取消");
  expect(app.texts("id:close-confirm-note").join("")).toContain("确认");

  // Compact window: the card stays inside the viewport with both actions.
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:close-confirm-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const card = app.layout("id:close-confirm-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  const approve = app.layout("id:close-confirm-approve")!;
  expect(approve.y + approve.height).toBeLessThanOrEqual(600);
  const deny = app.layout("id:close-confirm-deny")!;
  expect(deny.y + deny.height).toBeLessThanOrEqual(600);

  // A short compact viewport still keeps both actions inside the card; the
  // body scrolls instead of pushing the buttons off screen.
  await app.setViewport(420, 420);
  await app.waitUntil(
    () => (app.layout("id:close-confirm-card")?.width ?? 0) <= 420,
    { timeout: 5000 },
  );
  const shortCard = app.layout("id:close-confirm-card")!;
  expect(shortCard.y).toBeGreaterThanOrEqual(0);
  expect(shortCard.y + shortCard.height).toBeLessThanOrEqual(420);
  const shortApprove = app.layout("id:close-confirm-approve")!;
  expect(shortApprove.y + shortApprove.height).toBeLessThanOrEqual(420);
  const shortDeny = app.layout("id:close-confirm-deny")!;
  expect(shortDeny.y + shortDeny.height).toBeLessThanOrEqual(420);
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:close-confirm-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );

  // Android back keeps the session running.
  await app.press("id:fixture-back");
  await app.waitUntil(() => !app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal")).toBe(true);

  // Confirm closes the busy tab and spawns a fresh terminal.
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  await app.press("id:close-confirm-approve");
  await app.waitUntil(() => !app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
});

test("android close pane asks before ending a foreground program", async () => {
  const app = await open("./../App.tsx", ANDROID_ZH);
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 15000 });
  await app.wait(300);

  await app.type("id:terminal", `sleep 30${NL}`);
  await app.wait(400);

  await app.press("id:mobile-pane-menu");
  await app.waitUntil(() => app.texts().includes("关闭窗格"), {
    timeout: 5000,
  });
  await app.press("id:mobile-close-pane");
  await app.waitUntil(() => app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:close-confirm-warning").join("")).toContain(
    "前台有程序正在运行",
  );
  expect(app.shows("id:close-confirm-command-box")).toBe(false);

  // System back dismisses only the confirmation; the terminal stays.
  await app.back();
  await app.waitUntil(() => !app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal")).toBe(true);

  // Re-open and cancel with the visible button.
  await app.press("id:mobile-pane-menu");
  await app.waitUntil(() => app.texts().includes("关闭窗格"), {
    timeout: 5000,
  });
  await app.press("id:mobile-close-pane");
  await app.waitUntil(() => app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  await app.press("id:close-confirm-deny");
  await app.waitUntil(() => !app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal")).toBe(true);

  // Approving ends the program and replaces the last panel.
  await app.press("id:mobile-pane-menu");
  await app.waitUntil(() => app.texts().includes("关闭窗格"), {
    timeout: 5000,
  });
  await app.press("id:mobile-close-pane");
  await app.waitUntil(() => app.shows("id:close-confirm-overlay"), {
    timeout: 5000,
  });
  await app.press("id:close-confirm-approve");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
});
