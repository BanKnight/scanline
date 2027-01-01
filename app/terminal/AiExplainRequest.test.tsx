import { expect, test } from "nsh/test";
import type { TerminalRef } from "nsh/base";

import { DEFAULT_AI_CONFIG, DEFAULT_CONFIG } from "../settings/config";
import type { CommandBlock } from "./blocks";
import { open } from "./testSupport";
import { TerminalWorkspace } from "./workspace";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;
const OLLAMA_CHAT = "POST http://localhost:11434/api/chat";

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

function runningBlock(command: string): string {
  return `printf '${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n${mark("133;C")}'`;
}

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

function pluginWorkspace(
  options: ConstructorParameters<typeof TerminalWorkspace>[0] = {},
): TerminalWorkspace {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    ...options,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "blocks.read", "session:s1");
  workspace.plugins.authorization.allow("demo", "ai.explain", "session:s1");
  workspace.plugins.authorization.allow("demo", "ai.explain", "session:s2");
  workspace.plugins.authorization.allow("demo", "terminals.read");
  workspace.plugins.authorization.allow("demo", "terminals.exec", "session:s1");
  workspace.configure({
    ...DEFAULT_CONFIG,
    ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "llama3.2" },
  });
  const session = workspace.sessionFor(workspace.focusedPanel());
  if (session === undefined) throw new Error("missing session");
  session.updateTitle("Build log");
  session.attach("terminal", fakeRef());
  return workspace;
}

async function refreshAudit(app: {
  press: (label: string) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  texts: (label?: string) => string[];
}, expected: (audit: string) => boolean) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await app.press("id:fixture-audit-refresh");
    if (expected(app.texts("id:fixture-audit").join(""))) return;
    await app.wait(100);
  }
  throw new Error("audit refresh did not reach the expected text");
}

function waitFor<T>(
  check: () => T | undefined | null | false,
  timeout = 2000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      let value: T | undefined | null | false;
      try {
        value = check();
      } catch (cause) {
        reject(cause);
        return;
      }
      if (value !== undefined && value !== null && value !== false) {
        resolve(value);
        return;
      }
      if (Date.now() - started > timeout) {
        reject(new Error("timed out waiting for condition"));
        return;
      }
      setTimeout(tick, 10);
    };
    tick();
  });
}

function waitBlocks(
  workspace: TerminalWorkspace,
  check: (blocks: CommandBlock[]) => boolean,
  timeout = 3000,
): Promise<CommandBlock[]> {
  return waitFor(() => {
    const session = workspace.sessionFor(workspace.focusedPanel());
    if (session === undefined) return null;
    const blocks = session.recentBlocks();
    return check(blocks) ? blocks : null;
  }, timeout);
}

async function seedDoneBlock(
  workspace: TerminalWorkspace,
  command: string,
): Promise<CommandBlock> {
  const session = workspace.sessionFor(workspace.focusedPanel());
  if (session === undefined) throw new Error("missing session");
  const started = Date.now();
  while (session.status() !== "running") {
    if (Date.now() - started > 5000) {
      throw new Error(`shell did not start: ${session.status()}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 150));
  const before = session.recentBlocks(10).length;
  session.send(`${fakeBlock(command, "OUT", 0)}${NL}`);
  const blocks = await waitBlocks(
    workspace,
    (list) =>
      list.length > before &&
      list[list.length - 1]!.state === "done" &&
      list[list.length - 1]!.command === command,
    8000,
  );
  return blocks[blocks.length - 1]!;
}

function ollamaBody(text: string): unknown {
  return { message: { content: text } };
}

function ollamaResponse(text: string) {
  return { body: { message: { content: text } } };
}

test("ai explain requests refuse when disabled or misconfigured and never call the provider", async () => {
  let calls = 0;
  const workspace = pluginWorkspace({
    aiFetch: () => {
      calls += 1;
      return Promise.resolve(new Response(JSON.stringify({})));
    },
    aiEnv: {},
  });
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo FIRST");

    // Missing session, missing block and active block are refused.
    expect(api.ai.explain("demo", "s2", block.id)).toBe("refused");
    expect(api.ai.explain("demo", "s1", block.id + 99)).toBe("refused");
    const session = workspace.sessionFor(workspace.focusedPanel())!;
    session.send(`${runningBlock("sleep 30")}${NL}`);
    const active = await waitBlocks(
      workspace,
      (list) =>
        list[list.length - 1]!.command === "sleep 30" &&
        list[list.length - 1]!.state === "running",
    );
    expect(api.ai.explain("demo", "s1", active[active.length - 1]!.id)).toBe(
      "refused",
    );

    // explain = false is refused without opening the overlay.
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: {
        ...DEFAULT_AI_CONFIG,
        provider: "ollama",
        model: "llama3.2",
        explain: false,
      },
    });
    expect(api.ai.explain("demo", "s1", block.id)).toBe("refused");
    expect(workspace.aiExplainRequest()).toBeNull();

    // Unconfigured provider is refused.
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: { ...DEFAULT_AI_CONFIG },
    });
    expect(api.ai.explain("demo", "s1", block.id)).toBe("refused");
    expect(workspace.aiExplainRequest()).toBeNull();

    // Missing model is refused.
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "" },
    });
    expect(api.ai.explain("demo", "s1", block.id)).toBe("refused");
    expect(workspace.aiExplainRequest()).toBeNull();

    // Remote provider without the key env var is refused.
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: {
        ...DEFAULT_AI_CONFIG,
        provider: "openai",
        model: "gpt-4o-mini",
        apiKeyEnv: "OPENAI_API_KEY",
      },
    });
    expect(api.ai.explain("demo", "s1", block.id)).toBe("refused");
    expect(workspace.aiExplainRequest()).toBeNull();

    // Invalid key env for the provider is refused.
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: {
        ...DEFAULT_AI_CONFIG,
        provider: "ollama",
        model: "llama3.2",
        apiKeyEnv: "OPENAI_API_KEY",
      },
    });
    expect(api.ai.explain("demo", "s1", block.id)).toBe("refused");
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(calls).toBe(0);
    expect(workspace.auditEvents().length).toBe(0);
  } finally {
    workspace.dispose();
  }
});

test("ai explain overlay gates, denies and runs the host-side call only after approval", async () => {
  const requests: { url: string; headers: Record<string, string>; body: unknown }[] =
    [];
  const pending: { resolve: ((response: Response) => void) | null } = {
    resolve: null,
  };
  const workspace = pluginWorkspace({
    aiEnv: {},
    aiFetch: (input, init) => {
      requests.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(String(init?.body ?? "{}")) as unknown,
      });
      return new Promise<Response>((resolve) => {
        pending.resolve = resolve;
      });
    },
  });
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo FIRST");

    // Unauthorized extension use is denied (kernel audit).
    workspace.plugins.authorization.clearOwner("demo");
    for (const [capability, resource] of [
      ["blocks.read", "session:s1"],
      ["terminals.read", undefined],
      ["terminals.exec", "session:s1"],
    ] as const) {
      workspace.plugins.authorization.allow("demo", capability, resource);
    }
    expect(() => api.ai.explain("demo", "s1", block.id)).toThrow();
    workspace.plugins.authorization.allow("demo", "ai.explain", "session:s1");
    workspace.plugins.authorization.allow("demo", "audit.read");

    expect(
      api.ai.explain("demo", "s1", block.id, "explain\u0007 failure"),
    ).toBe("pending");
    const request = workspace.aiExplainRequest();
    expect(request?.sessionId).toBe("s1");
    expect(request?.panelId).toBe("terminal");
    expect(request?.blockId).toBe(block.id);
    expect(request?.sessionLabel).toBe("Build log");
    expect(request?.command).toBe("echo FIRST");
    expect(request?.actor).toBe("plugin:demo");
    expect(request?.task).toBe("explain failure");
    expect(request?.provider).toBe("Ollama");
    expect(request?.local).toBe(true);
    expect(request?.error).toBeUndefined();
    expect(workspace.hasGlobalApproval()).toBe(true);
    expect(api.terminals.status("demo").approvalPending).toBe(true);
    expect(workspace.auditEvents().length).toBe(0);
    expect(requests.length).toBe(0);

    // Busy while the overlay is open: further writes/exec/AI requests refuse.
    expect(api.ai.explain("demo", "s1", block.id)).toBe("refused");
    expect(api.terminals.exec("demo", "s1", "echo second")).toBe("refused");
    expect(workspace.requestAiCommand("terminal", "echo second")).toBe(false);
    expect(workspace.aiExplainRequest()).not.toBeNull();

    // Deny records a deny audit, clears the overlay and sends nothing.
    expect(workspace.resolveAiExplain("deny")).toBe(true);
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(workspace.hasGlobalApproval()).toBe(false);
    const denied = workspace.auditEvents().at(-1)!;
    expect(denied.kind).toBe("deny");
    expect(denied.blockId).toBe(block.id);
    expect(denied.command).toBe("echo FIRST");
    expect(denied.decision).toBe("deny");
    expect(denied.source).toBe("plugin");
    expect(denied.actor).toBe("plugin:demo");
    expect(denied.detail).toBe("explain failure");
    expect(requests.length).toBe(0);

    // Android back denies with the session-label fallback.
    expect(api.ai.explain("demo", "s1", block.id)).toBe("pending");
    expect(workspace.handleBack()).toBe(true);
    expect(workspace.aiExplainRequest()).toBeNull();
    const backDenied = workspace.auditEvents().at(-1)!;
    expect(backDenied.kind).toBe("deny");
    expect(backDenied.detail).toBe("Build log");
    expect(requests.length).toBe(0);

    // Approval: approval audit first, overlay stays modal in loading state,
    // the provider call runs host-side and the result is stored on the block.
    const auditBefore = workspace.auditEvents().length;
    workspace.configure(
      {
        ...DEFAULT_CONFIG,
        ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "llama3.2" },
      },
      "zh-CN",
    );
    expect(api.ai.explain("demo", "s1", block.id, "explain")).toBe("pending");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    expect(workspace.aiExplainRequest()?.loading).toBe(true);
    expect(workspace.hasGlobalApproval()).toBe(true);
    expect(workspace.resolveAiExplain("allow")).toBe(false);
    expect(workspace.auditEvents().length).toBe(auditBefore + 1);
    const approved = workspace.auditEvents().at(-1)!;
    expect(approved.kind).toBe("approval");
    expect(approved.blockId).toBe(block.id);
    expect(approved.command).toBe("echo FIRST");
    expect(approved.decision).toBe("allow");
    expect(approved.source).toBe("plugin");
    expect(approved.actor).toBe("plugin:demo");
    expect(approved.detail).toBe("explain");
    expect(requests.length).toBe(1);
    expect(requests[0]!.url).toBe("http://localhost:11434/api/chat");
    expect(requests[0]!.headers.authorization).toBe(undefined);
    const payload = requests[0]!.body as {
      messages: { content: string }[];
      stream: boolean;
    };
    expect(payload.stream).toBe(false);
    expect(payload.messages[0]!.content).toContain("untrusted");
    expect(payload.messages[0]!.content).toContain("Simplified Chinese");
    expect(payload.messages[1]!.content).toContain('"command":"echo FIRST"');
    expect(payload.messages[1]!.content).toContain('"exit_code":0');

    pending.resolve?.(
      new Response(JSON.stringify(ollamaBody("Likely cause: none.")), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await waitFor(() => workspace.aiExplainRequest() === null);
    const stored = workspace
      .sessionFor(workspace.focusedPanel())!
      .blockById(block.id);
    expect(stored?.aiExplain?.text).toBe("Likely cause: none.");
    expect(stored?.aiExplain?.provider).toBe("ollama");
    expect(stored?.aiExplain?.model).toBe("llama3.2");
    expect(stored?.aiExplain?.local).toBe(true);
    const aiEvent = workspace.auditEvents().at(-1)!;
    expect(aiEvent.kind).toBe("ai");
    expect(aiEvent.blockId).toBe(block.id);
    expect(aiEvent.detail).toBe("Ollama (local)");
    expect(workspace.hasGlobalApproval()).toBe(false);
    expect(workspace.trustRules().length).toBe(0);
    expect(
      workspace.auditEvents().some((event) => event.kind === "rule-hit"),
    ).toBe(false);

    // Deny audit is readable through the extension audit namespace.
    expect(
      workspace.plugins.api
        .audit.recent("demo")
        .some(
          (event) =>
            event.kind === "approval" &&
            event.command === "echo FIRST" &&
            event.source === "plugin",
        ),
    ).toBe(true);
  } finally {
    workspace.dispose();
  }
});

test("ai explain failures stay localized, keep the overlay open and never leak provider bodies", async () => {
  let status = 500;
  let body = "SECRET_UPSTREAM_BODY";
  const workspace = pluginWorkspace({
    aiEnv: {},
    aiFetch: () => {
      return Promise.resolve(
        new Response(body, {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    },
  });
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo FIRST");

    expect(api.ai.explain("demo", "s1", block.id)).toBe("pending");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest()?.loading === false);
    const failed = workspace.aiExplainRequest();
    expect(failed).not.toBeNull();
    expect(failed?.errorText).toContain("HTTP 500");
    expect(failed?.errorText).not.toContain("SECRET_UPSTREAM_BODY");
    expect(workspace.hasGlobalApproval()).toBe(true);
    const approvedCount = workspace
      .auditEvents()
      .filter((event) => event.kind === "approval").length;
    expect(approvedCount).toBe(1);

    // Retrying success: the same overlay resolves and the block is updated.
    status = 200;
    body = JSON.stringify(ollamaBody("Retried explanation."));
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest() === null);
    const stored = workspace
      .sessionFor(workspace.focusedPanel())!
      .blockById(block.id);
    expect(stored?.aiExplain?.text).toBe("Retried explanation.");
    expect(
      workspace.auditEvents().filter((event) => event.kind === "approval").length,
    ).toBe(2);

    // If the block leaves while the overlay is open, approval shows
    // unavailable, sends nothing and records no approval.
    expect(api.ai.explain("demo", "s1", block.id)).toBe("pending");
    expect(workspace.deleteBlock("terminal", block.id)).toBe(true);
    const beforeFail = workspace.auditEvents().length;
    expect(workspace.resolveAiExplain("allow")).toBe(false);
    const unavailable = workspace.aiExplainRequest();
    expect(unavailable?.error).toBe("unavailable");
    expect(workspace.auditEvents().length).toBe(beforeFail);
    expect(workspace.resolveAiExplain("deny")).toBe(true);
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(workspace.auditEvents().at(-1)?.kind).toBe("deny");

    // If explain is turned off after the request opens, approval reports
    // unconfigured and does not call the provider.
    const second = await seedDoneBlock(workspace, "echo SECOND");
    expect(api.ai.explain("demo", "s1", second.id)).toBe("pending");
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: { ...DEFAULT_AI_CONFIG, provider: "ollama", model: "llama3.2", explain: false },
    });
    expect(workspace.resolveAiExplain("allow")).toBe(false);
    expect(workspace.aiExplainRequest()?.errorText).toContain(
      "turned off in settings",
    );
    expect(workspace.aiExplainRequest()?.errorText).not.toContain(
      "No AI provider",
    );
    expect(workspace.resolveAiExplain("deny")).toBe(true);
  } finally {
    workspace.dispose();
  }
});

test("cancelling an in-flight AI explain aborts silently and panel close denies a pending request", async () => {
  let aborted = false;
  const workspace = pluginWorkspace({
    aiEnv: {},
    aiFetch: (_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    },
  });
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo FIRST");
    expect(api.ai.explain("demo", "s1", block.id, "slow")).toBe("pending");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest()?.loading === true);
    const approvals = workspace
      .auditEvents()
      .filter((event) => event.kind === "approval").length;
    expect(approvals).toBe(1);

    // Cancelling while in flight aborts the request and leaves no extra audit.
    expect(workspace.resolveAiExplain("deny")).toBe(true);
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(aborted).toBe(true);
    expect(workspace.auditEvents().length).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(1);

    // Closing the panel while the provider call is in flight aborts it without
    // recording another audit; a pending (unapproved) request records deny.
    expect(api.ai.explain("demo", "s1", block.id, "closing")).toBe("pending");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest()?.loading === true);
    const afterSecondApproval = workspace.auditEvents().length;
    expect(afterSecondApproval).toBe(2);
    workspace.handlePanelRemove("terminal");
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(afterSecondApproval);
    expect(workspace.auditEvents().at(-1)?.kind).toBe("approval");
  } finally {
    workspace.dispose();
  }
});

test("disposing a workspace aborts an in-flight AI explain and clears a pending request without auditing", async () => {
  let aborted = false;
  const inFlight = pluginWorkspace({
    aiEnv: {},
    aiFetch: (_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    },
  });
  const block = await seedDoneBlock(inFlight, "echo DISPOSE");
  expect(
    inFlight.plugins.api.ai.explain("demo", "s1", block.id, "dispose"),
  ).toBe("pending");
  expect(inFlight.resolveAiExplain("allow")).toBe(true);
  await waitFor(() => inFlight.aiExplainRequest()?.loading === true);
  const auditBeforeDispose = inFlight.auditEvents().length;
  inFlight.dispose();
  expect(aborted).toBe(true);
  expect(inFlight.aiExplainRequest()).toBeNull();
  expect(inFlight.hasGlobalApproval()).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(inFlight.auditEvents().length).toBe(auditBeforeDispose);
  // Calls after dispose are refused and never touch the provider again.
  expect(inFlight.resolveAiExplain("allow")).toBe(false);

  // A pending (unapproved) request is dropped without a deny audit on dispose.
  const pendingWorkspace = pluginWorkspace({ aiEnv: {}, aiFetch: () => {
    throw new Error("provider must not be called");
  } });
  try {
    const pendingBlock = await seedDoneBlock(pendingWorkspace, "echo PENDING");
    expect(
      pendingWorkspace.plugins.api.ai.explain("demo", "s1", pendingBlock.id),
    ).toBe("pending");
    expect(pendingWorkspace.auditEvents().length).toBe(0);
    pendingWorkspace.dispose();
    expect(pendingWorkspace.aiExplainRequest()).toBeNull();
    expect(pendingWorkspace.auditEvents().length).toBe(0);
  } finally {
    pendingWorkspace.dispose();
  }
});

test("closing a panel with a pending AI explain request records a deny audit and skips the provider", async () => {
  let calls = 0;
  const workspace = pluginWorkspace({
    aiEnv: {},
    aiFetch: () => {
      calls += 1;
      return Promise.resolve(new Response(JSON.stringify({})));
    },
  });
  try {
    const block = await seedDoneBlock(workspace, "echo CLOSE_PENDING");
    expect(
      workspace.plugins.api.ai.explain("demo", "s1", block.id, "pending close"),
    ).toBe("pending");
    expect(workspace.aiExplainRequest()).not.toBeNull();
    expect(workspace.auditEvents().length).toBe(0);
    workspace.handlePanelRemove("terminal");
    expect(workspace.aiExplainRequest()).toBeNull();
    expect(workspace.hasGlobalApproval()).toBe(false);
    expect(calls).toBe(0);
    const denied = workspace.auditEvents().at(-1)!;
    expect(denied.kind).toBe("deny");
    expect(denied.blockId).toBe(block.id);
    expect(denied.command).toBe("echo CLOSE_PENDING");
    expect(denied.decision).toBe("deny");
    expect(denied.source).toBe("plugin");
    expect(denied.actor).toBe("plugin:demo");
    expect(denied.detail).toBe("pending close");
  } finally {
    workspace.dispose();
  }
});

test("provider responses are sanitized and default-looking output stays retryable", async () => {
  let reply = "";
  const workspace = pluginWorkspace({
    aiEnv: {},
    aiFetch: () =>
      Promise.resolve(
        new Response(JSON.stringify(ollamaBody(reply)), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
  });
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo RESPONSE");
    const bidi = String.fromCodePoint(0x202e);
    const zeroWidth = String.fromCodePoint(0x200b);
    const tag = String.fromCodePoint(0xe0041);
    const nbsp = String.fromCodePoint(0x00a0);
    const softHyphen = String.fromCodePoint(0x00ad);

    // A response carrying bidi/zero-width/tag marks and lookalike blanks is
    // sanitized before it is stored on the block.
    reply = `Cause${bidi}:${zeroWidth} ${tag}missing${nbsp}file${softHyphen}`;
    expect(api.ai.explain("demo", "s1", block.id)).toBe("pending");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest() === null);
    const stored = workspace
      .sessionFor(workspace.focusedPanel())!
      .blockById(block.id);
    expect(stored?.aiExplain?.text).toBe("Cause: missing file");

    // A response made only of invisible marks is an invalid response: the
    // overlay stays open and retryable instead of storing an empty block.
    reply = `${bidi}${zeroWidth}${tag}${softHyphen}   `;
    expect(api.ai.explain("demo", "s1", block.id)).toBe("pending");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest()?.loading === false);
    const failed = workspace.aiExplainRequest();
    expect(failed).not.toBeNull();
    expect(failed?.errorText).not.toBe("");
    expect(failed?.retryable).toBe(true);
    expect(
      workspace.sessionFor(workspace.focusedPanel())!.blockById(block.id)
        ?.aiExplain?.text,
    ).toBe("Cause: missing file");

    // Retrying with a real reply stores the replacement explanation.
    reply = `${bidi}Fixed.${zeroWidth}`;
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest() === null);
    expect(
      workspace.sessionFor(workspace.focusedPanel())!.blockById(block.id)
        ?.aiExplain?.text,
    ).toBe("Fixed.");
  } finally {
    workspace.dispose();
  }
});

test("AI explain request falls back to the provider name and sanitizes bidi", async () => {
  const conversation: {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
    rawBody: string;
  }[] = [];
  const workspace = pluginWorkspace({
    aiEnv: { OPENAI_API_KEY: "sk-test-secret" },
    aiFetch: (input, init) => {
      const rawBody = String(init?.body ?? "{}");
      conversation.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(rawBody) as Record<string, unknown>,
        rawBody,
      });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Remote explanation." } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    },
  });
  try {
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: {
        ...DEFAULT_AI_CONFIG,
        provider: "openai",
        model: "gpt-4o-mini",
        apiKeyEnv: "OPENAI_API_KEY",
      },
    });
    const api = workspace.plugins.api;
    const isolate = String.fromCharCode(0x2066);
    const bidi = String.fromCharCode(0x202e);
    const zeroWidth = String.fromCharCode(0x200b);
    const tag = String.fromCodePoint(0xe0041);
    const softHyphen = String.fromCharCode(0x00ad);
    const variation = String.fromCharCode(0xfe0f);
    const nbsp = String.fromCharCode(0x00a0);
    const block = await seedDoneBlock(workspace, `echo ${isolate}REMOTE`);
    const task = `goal ${bidi}${zeroWidth}${tag}${softHyphen}${variation}${nbsp}hint`;
    expect(api.ai.explain("demo", "s1", block.id, task)).toBe("pending");
    const request = workspace.aiExplainRequest()!;
    expect(request.provider).toBe("OpenAI");
    expect(request.local).toBe(false);
    expect(request.command).not.toContain(isolate);
    expect(request.task).toBe("goal hint");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest() === null);
    const stored = workspace
      .sessionFor(workspace.focusedPanel())!
      .blockById(block.id);
    expect(stored?.aiExplain?.local).toBe(false);
    expect(stored?.aiExplain?.text).toBe("Remote explanation.");
    expect(conversation.length).toBe(1);
    const sent = conversation[0]!;
    expect(sent.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(sent.headers.authorization).toBe("Bearer sk-test-secret");

    // The provider body carries exactly what the approval overlay and audit
    // command showed — no bidi/zero-width/tag/variation/lookalike blank marks.
    const messages = sent.body.messages as { content: string }[];
    const userText = messages[1]!.content;
    const data = JSON.parse(userText.slice(userText.indexOf("{")));
    expect(data.command).toBe(request.command);
    expect(data.output).toBe(request.output);
    expect(data.task).toBe(request.task);
    for (const mark of [isolate, bidi, zeroWidth, tag, softHyphen, variation, nbsp]) {
      expect(sent.rawBody.includes(mark)).toBe(false);
      expect(data.command.includes(mark)).toBe(false);
      expect(data.output.includes(mark)).toBe(false);
      expect(data.task.includes(mark)).toBe(false);
    }
    // The approval audit command equals the preview and the sent command.
    const approval = workspace
      .auditEvents()
      .filter((event) => event.kind === "approval")
      .at(-1)!;
    expect(approval.command).toBe(request.command);
    expect(approval.command).toBe(data.command);
    expect(approval.detail).toBe(request.task);
    expect(workspace.auditEvents().at(-1)?.kind).toBe("ai");
    expect(workspace.auditEvents().at(-1)?.detail).toBe("OpenAI");
    expect(workspace.auditEvents().some((e) => e.kind === "rule-hit")).toBe(
      false,
    );
  } finally {
    workspace.dispose();
  }
});

test("ai explain request overlay asks first, approves into a block explanation, and denies via Esc", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: (request) => {
        const body = (request.body ?? "") as string;
        return body.includes("echo PLUGIN_AI")
          ? ollamaResponse("PLUGIN_AI explanation.")
          : ollamaResponse("Unexpected request.");
      },
    },
  });
    await app.waitUntil(() => app.texts().includes("Running"), {
      timeout: 10000,
    });
    await app.wait(300);
    await app.type(
      "id:terminal",
      `${fakeBlock("echo PLUGIN_AI", "PLUGIN_AI", 0)}${NL}`,
    );
    await app.waitUntil(
      () => app.texts().some((text) => text.includes("PLUGIN_AI")),
      { timeout: 5000 },
    );
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await app.press("id:fixture-audit-refresh");
      if (app.texts("id:fixture-block-count").join("") === "blocks:1") break;
      await app.wait(100);
    }
    expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");

    // Opening the request shows the confirmation overlay with source,
    // target, task, provider scope, command/output preview and note.
    await app.press("id:fixture-ai-explain");
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    expect(app.texts("id:fixture-ai-outcome").join("")).toBe("pending");
    expect(app.texts("id:ai-explain-title").join("")).toContain("Explain block");
    expect(app.texts("id:ai-explain-source").join("")).toContain("plugin:demo");
    expect(app.texts("id:ai-explain-target").join("")).toContain("block #1");
    expect(app.texts("id:ai-explain-task").join("")).toContain("from plugin");
    expect(app.texts("id:ai-explain-provider").join("")).toContain("Ollama");
    expect(app.texts("id:ai-explain-provider").join("")).toContain("local");
    expect(app.texts("id:ai-explain-command-label").join("")).toBe(
      "Command to send",
    );
    expect(app.texts("id:ai-explain-command").join("")).toBe("echo PLUGIN_AI");
    expect(app.texts("id:ai-explain-output-label").join("")).toBe(
      "Output to send",
    );
    expect(app.texts("id:ai-explain-output").join("")).toBe("PLUGIN_AI");
    expect(app.shows("id:ai-explain-truncated")).toBe(false);
    expect(app.texts("id:ai-explain-warning").join("")).toContain(
      "never receives",
    );
    expect(app.texts("id:ai-explain-note").join("")).toContain("allowlist");
    expect(app.shows("id:ai-explain-error")).toBe(false);
    expect(app.requests().length).toBe(0);

    // No working state is shown until the request is approved.
    expect(app.shows("id:ai-explain-working")).toBe(false);

    // While the overlay is open other plugin requests are refused.
    await app.press("id:fixture-plugin-exec");
    expect(app.texts("id:fixture-outcome").join("")).toBe("refused");
    await app.press("id:fixture-ai-explain");
    expect(app.texts("id:fixture-ai-outcome").join("")).toBe("refused");

    // Esc denies and records a deny audit without calling the provider.
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    await refreshAudit(app, (audit) =>
      audit.includes("deny|plugin|plugin:demo|deny|echo PLUGIN_AI|-|-"),
    );
    expect(app.requests().length).toBe(0);

    // Approval calls the provider, keeps the overlay while loading and
    // writes the explanation onto the block.
    await app.press("id:fixture-ai-explain");
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    await app.press("id:ai-explain-approve");
    await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    expect(app.requests().length).toBe(1);
    expect(app.requests()[0]!.url).toBe("http://localhost:11434/api/chat");
    await refreshAudit(app, (audit) =>
      audit.includes("approval|plugin|plugin:demo|allow|echo PLUGIN_AI|-|-"),
    );
    expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");

    // Open the block detail view to confirm the explanation is stored and
    // shown with its source.
    await app.press("id:blocks-toggle-terminal");
    await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
    await app.press("id:block-detail-open-1");
    await app.waitUntil(() => app.shows("id:block-detail-ai"), {
      timeout: 5000,
    });
    expect(app.texts("id:block-detail-ai-text").join("")).toBe(
      "PLUGIN_AI explanation.",
    );
    expect(app.texts("id:block-detail-ai-source").join("")).toContain(
      "Ollama local",
    );
    await app.press("id:block-detail-back");
    await app.waitUntil(() => !app.shows("id:block-detail-view"), {
      timeout: 5000,
    });

    // When the block disappears, approval shows unavailable and sends nothing.
    await app.press("id:fixture-ai-explain");
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    await app.press("id:fixture-block-remove");
    await app.press("id:fixture-audit-refresh");
    await app.waitUntil(
      () => app.texts("id:fixture-block-count").join("") === "blocks:0",
      { timeout: 5000 },
    );
    await app.press("id:ai-explain-approve");
    await app.waitUntil(() => app.shows("id:ai-explain-error"), {
      timeout: 5000,
    });
    expect(app.texts("id:ai-explain-error").join("")).toContain(
      "no longer available",
    );
    expect(app.accessibility("id:ai-explain-approve")?.disabled).toBe(true);
    expect(app.requests().length).toBe(1);
    await app.press("id:ai-explain-deny");
    await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });

    // Android back denies a pending request.
    await app.type(
      "id:terminal",
      `${fakeBlock("echo PLUGIN_AI2", "PLUGIN_AI2", 0)}${NL}`,
    );
    await app.waitUntil(
      () => app.texts().some((text) => text.includes("PLUGIN_AI2")),
      { timeout: 5000 },
    );
    await app.press("id:fixture-ai-explain");
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    await app.press("id:fixture-back");
    await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    await app.press("id:fixture-ai-off");
    await app.waitUntil(
      () => app.accessibility("id:fixture-ai-off") !== null,
      { timeout: 1000 },
    );
    await app.wait(100);
    await app.press("id:fixture-ai-explain");
    expect(app.texts("id:fixture-ai-outcome").join("")).toBe("refused");
    expect(app.shows("id:ai-explain-overlay")).toBe(false);
});

test("ai explain non-retryable errors disable approval and the preview matches the sent body", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: () => ollamaResponse("SHOULD_NOT_BE_SENT"),
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), {
    timeout: 10000,
  });
  await app.wait(300);
  const bidi = String.fromCodePoint(0x202e);
  const zeroWidth = String.fromCodePoint(0x200b);
  const isolate = String.fromCodePoint(0x2066);
  const nbsp = String.fromCodePoint(0x00a0);
  // Build the dangerous characters without embedding escapes in the command.
  const command = `echo ${isolate}PREVIEW${bidi}OK${zeroWidth}`;
  await app.type(
    "id:terminal",
    `${fakeBlock(command, `OUT${bidi}PUT${zeroWidth}${nbsp}END`, 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("PREVIEW")),
    { timeout: 5000 },
  );
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await app.press("id:fixture-audit-refresh");
    if (app.texts("id:fixture-block-count").join("") === "blocks:1") break;
    await app.wait(100);
  }
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");
  await app.press("id:fixture-ai-explain");
  await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
    timeout: 5000,
  });
  // Preview shows the sanitized text that would be sent (no bidi marks).
  const previewCommand = app.texts("id:ai-explain-command").join("");
  const previewOutput = app.texts("id:ai-explain-output").join("");
  expect(previewCommand).toContain("echo PREVIEWOK");
  expect(previewOutput).toContain("OUTPUT END");
  expect(previewCommand.includes(bidi)).toBe(false);
  expect(previewCommand.includes(zeroWidth)).toBe(false);
  expect(previewCommand.includes(isolate)).toBe(false);
  expect(previewOutput.includes(bidi)).toBe(false);
  expect(previewOutput.includes(zeroWidth)).toBe(false);
  expect(previewOutput.includes(nbsp)).toBe(false);
  await app.press("id:ai-explain-approve");
  await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
    timeout: 5000,
  });
  expect(app.requests().length).toBe(1);
  const rawBody = app.requests()[0]!.body ?? "";
  const body = JSON.parse(rawBody) as { messages: { content: string }[] };
  const userContent = body.messages[1]!.content;
  const sent = JSON.parse(userContent.slice(userContent.indexOf("{"))) as {
    command: string;
    output: string;
  };
  expect(sent.command).toBe(previewCommand);
  expect(sent.output).toBe(previewOutput);
  expect(rawBody.includes(bidi)).toBe(false);
  expect(rawBody.includes(zeroWidth)).toBe(false);
  expect(rawBody.includes(isolate)).toBe(false);
  expect(rawBody.includes(nbsp)).toBe(false);
  await refreshAudit(app, (audit) => audit.includes("approval|plugin|plugin:demo|allow|echo PREVIEWOK"));

  // Disabling explain after a request is pending makes approval non-retryable
  // and disables the approve button.
  await app.type(
    "id:terminal",
    `${fakeBlock("echo SECOND_AI", "SECOND_AI", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("SECOND_AI")),
    { timeout: 5000 },
  );
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await app.press("id:fixture-audit-refresh");
    if (app.texts("id:fixture-block-count").join("") === "blocks:2") break;
    await app.wait(100);
  }
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:2");
  await app.press("id:fixture-ai-explain");
  await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-ai-off");
  await app.wait(100);
  await app.press("id:ai-explain-approve");
  await app.waitUntil(() => app.shows("id:ai-explain-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:ai-explain-error").join("")).toContain(
    "turned off in settings",
  );
  const disabledApprove = app.accessibility("id:ai-explain-approve")?.disabled;
  const disabledLabel = app.texts("id:ai-explain-approve").join("");
  const callsBefore = app.requests().length;
  expect(disabledApprove).toBe(true);
  expect(disabledLabel).not.toContain("Retry");
  expect(callsBefore).toBe(1);
  await app.press("id:ai-explain-deny");
  await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
    timeout: 5000,
  });
});

test("ai explain provider failure keeps the overlay retryable from the UI", async () => {
  let calls = 0;
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: () => {
        calls += 1;
        return calls === 1
          ? { status: 500, body: "SECRET_UPSTREAM_BODY" }
          : ollamaResponse("Recovered explanation.");
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), {
    timeout: 10000,
  });
  await app.wait(300);
  await app.type(
    "id:terminal",
    `${fakeBlock("echo RETRY_AI", "RETRY_AI", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("RETRY_AI")),
    { timeout: 5000 },
  );
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await app.press("id:fixture-audit-refresh");
    if (app.texts("id:fixture-block-count").join("") === "blocks:1") break;
    await app.wait(100);
  }
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");

  await app.press("id:fixture-ai-explain");
  await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
    timeout: 5000,
  });
  await app.press("id:ai-explain-approve");
  await app.waitUntil(() => app.shows("id:ai-explain-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:ai-explain-error").join("")).toContain("HTTP 500");
  expect(app.texts().join("")).not.toContain("SECRET_UPSTREAM_BODY");
  expect(app.shows("id:ai-explain-overlay")).toBe(true);
  expect(app.accessibility("id:ai-explain-approve")?.disabled).toBe(false);
  expect(app.texts("id:ai-explain-approve").join("")).toContain("Retry");
  expect(app.requests().length).toBe(1);

  await app.press("id:ai-explain-approve");
  await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
    timeout: 5000,
  });
  expect(app.requests().length).toBe(2);
  await refreshAudit(app, (audit) => {
    const lines = audit.split("\n");
    return (
      lines.filter((line) => line.startsWith("approval|plugin|plugin:demo|allow|echo RETRY_AI"))
        .length === 2
    );
  });
  expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.press("id:block-detail-open-1");
  await app.waitUntil(() => app.shows("id:block-detail-ai"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-detail-ai-text").join("")).toBe(
    "Recovered explanation.",
  );
});

test("ai explain overlay is localized in Chinese and fits a compact window", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
    await app.waitUntil(() => app.texts().includes("运行中"), {
      timeout: 10000,
    });
    await app.wait(300);
    await app.type(
      "id:terminal",
      `${fakeBlock("echo 中文块", "中文块", 0)}${NL}`,
    );
    await app.waitUntil(
      () => app.texts().some((text) => text.includes("中文块")),
      { timeout: 5000 },
    );
    await app.press("id:fixture-audit-refresh");
    await app.waitUntil(
      () => app.texts("id:fixture-block-count").join("") === "blocks:1",
      { timeout: 5000 },
    );
    await app.press("id:fixture-ai-explain");
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    expect(app.texts("id:ai-explain-title").join("")).toContain(
      "解释命令块 · 插件请求发送给 AI",
    );
    expect(app.texts("id:ai-explain-source").join("")).toContain("请求来源");
    expect(app.texts("id:ai-explain-target").join("")).toContain("目标：");
    expect(app.texts("id:ai-explain-provider").join("")).toContain("本地");
    expect(app.texts("id:ai-explain-command-label").join("")).toBe(
      "将发送的命令",
    );
    expect(app.texts("id:ai-explain-output-label").join("")).toBe(
      "将发送的输出",
    );
    expect(app.texts("id:ai-explain-output").join("")).toContain("中文块");
    expect(app.texts("id:ai-explain-warning").join("")).toContain("扩展始终");
    expect(app.texts("id:ai-explain-note").join("")).toContain("白名单");
    expect(app.texts("id:ai-explain-approve").join("")).toContain("用 AI 解释");

    await app.setViewport(560, 600);
    await app.waitUntil(
      () => (app.layout("id:ai-explain-card")?.width ?? 0) <= 560,
      { timeout: 5000 },
    );
    const card = app.layout("id:ai-explain-card")!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(560);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.y + card.height).toBeLessThanOrEqual(600);
    await app.press("id:ai-explain-deny");
    await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });

    // A long command and output scroll inside their preview boxes and an
    // error bar still leaves the action buttons inside a compact viewport.
    const longCommand = `echo ${"b".repeat(500)}`;
    const longOutput = `LONG_OUT ${"c".repeat(600)}`;
    await app.type(
      "id:terminal",
      `${fakeBlock(longCommand, longOutput, 2)}${NL}`,
    );
    await app.waitUntil(
      () => app.texts().some((text) => text.includes("LONG_OUT")),
      { timeout: 5000 },
    );
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await app.press("id:fixture-audit-refresh");
      if (app.texts("id:fixture-block-count").join("") === "blocks:2") break;
      await app.wait(100);
    }
    expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:2");
    await app.press("id:fixture-ai-explain");
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
    expect(app.texts("id:ai-explain-target").join("")).toContain("块 #2");
    expect(app.texts("id:ai-explain-command").join("").length).toBe(505);
    expect(app.texts("id:ai-explain-output").join("")).toContain("LONG_OUT");
    const commandScroll = app.layout("id:ai-explain-command-scroll")!;
    expect(commandScroll.height).toBeLessThanOrEqual(140);
    const outputScroll = app.layout("id:ai-explain-output-scroll")!;
    expect(outputScroll.height).toBeLessThanOrEqual(120);
    const approveBefore = app.layout("id:ai-explain-approve")!;
    expect(approveBefore.y).toBeGreaterThanOrEqual(0);
    expect(approveBefore.y + approveBefore.height).toBeLessThanOrEqual(600);

    // Removing the block makes approval fail with an inline error bar; the
    // compact card stays inside the viewport with the error visible.
    await app.press("id:fixture-block-remove");
    await app.press("id:ai-explain-approve");
    await app.waitUntil(() => app.shows("id:ai-explain-error"), {
      timeout: 5000,
    });
    expect(app.texts("id:ai-explain-error").join("")).toContain("该块已不可用");
    expect(app.accessibility("id:ai-explain-approve")?.disabled).toBe(true);
    const compactCard = app.layout("id:ai-explain-card")!;
    expect(compactCard.x).toBeGreaterThanOrEqual(0);
    expect(compactCard.x + compactCard.width).toBeLessThanOrEqual(560);
    expect(compactCard.y).toBeGreaterThanOrEqual(0);
    expect(compactCard.y + compactCard.height).toBeLessThanOrEqual(600);
    const approveAfter = app.layout("id:ai-explain-approve")!;
    expect(approveAfter.y).toBeGreaterThanOrEqual(0);
    expect(approveAfter.y + approveAfter.height).toBeLessThanOrEqual(600);
    const denyAfter = app.layout("id:ai-explain-deny")!;
    expect(denyAfter.y + denyAfter.height).toBeLessThanOrEqual(600);
    await app.press("id:ai-explain-deny");
    await app.waitUntil(() => !app.shows("id:ai-explain-overlay"), {
      timeout: 5000,
    });
});

test("ai explain approvals preserve the full command in the audit within its 512-char bound", async () => {
  const sent: string[] = [];
  const workspace = pluginWorkspace({
    aiEnv: {},
    aiFetch: (_input, init) => {
      const body = String(init?.body ?? "{}");
      sent.push(body);
      return Promise.resolve(
        new Response(JSON.stringify(ollamaBody("Audit explanation.")), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    },
  });
  try {
    const api = workspace.plugins.api;

    // Leading/trailing and whitespace-only commands stay in the audit log.
    const spaced = await seedDoneBlock(workspace, "  echo SPACED  ");
    expect(api.ai.explain("demo", "s1", spaced.id)).toBe("pending");
    expect(workspace.aiExplainRequest()?.command).toBe("  echo SPACED  ");
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest() === null);
    const spacedApproval = workspace
      .auditEvents()
      .filter((event) => event.kind === "approval")
      .at(-1)!;
    expect(spacedApproval.command).toBe("  echo SPACED  ");
    const spacedPayload = JSON.parse(sent.at(-1) ?? "{}") as {
      messages: { content: string }[];
    };
    const spacedUser = spacedPayload.messages[1]!.content;
    expect(spacedUser).toContain(
      JSON.stringify({ untrusted: true, command: "  echo SPACED  " }).slice(1, -1),
    );

    // A long command: the preview/sent payload keeps the 2000-char prompt
    // form, while the audit entry holds the 512-char canonical form with an
    // explicit clipping marker.
    const longCommand = `echo ${"a".repeat(900)}`;
    const longBlock = await seedDoneBlock(workspace, longCommand);
    expect(api.ai.explain("demo", "s1", longBlock.id)).toBe("pending");
    const preview = workspace.aiExplainRequest()?.command ?? "";
    expect(preview).toBe(longCommand);
    expect(workspace.resolveAiExplain("allow")).toBe(true);
    await waitFor(() => workspace.aiExplainRequest() === null);
    const longApproval = workspace
      .auditEvents()
      .filter((event) => event.kind === "approval")
      .at(-1)!;
    expect(longApproval.command?.length).toBe(512);
    expect(longApproval.command?.startsWith("echo aaaa")).toBe(true);
    expect(longApproval.command?.endsWith("…")).toBe(true);
    const longPayload = JSON.parse(sent.at(-1) ?? "{}") as {
      messages: { content: string }[];
    };
    const longUser = longPayload.messages[1]!.content;
    expect(longUser).toContain(
      JSON.stringify({ untrusted: true, command: preview }).slice(1, -1),
    );

    // The extension-facing audit copy matches the stored canonical form.
    workspace.plugins.authorization.allow("demo", "audit.read");
    const apiAudit = api.audit.recent("demo", 10);
    expect(
      apiAudit.find((event) => event.kind === "approval")?.command,
    ).toBe(longApproval.command);
  } finally {
    workspace.dispose();
  }
});

test("ai explain rejects approval when the provider or scope changed while pending", async () => {
  let calls = 0;
  const workspace = pluginWorkspace({
    aiEnv: { OPENAI_API_KEY: "sk-test-secret" },
    aiFetch: () => {
      calls += 1;
      return Promise.resolve(
        new Response(JSON.stringify(ollamaBody("Never sent.")), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    },
  });
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo CONFIG");
    expect(api.ai.explain("demo", "s1", block.id)).toBe("pending");
    expect(workspace.aiExplainRequest()?.provider).toBe("Ollama");
    expect(workspace.aiExplainRequest()?.local).toBe(true);
    // Switch from local Ollama to remote OpenAI while the request waits.
    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: {
        ...DEFAULT_AI_CONFIG,
        provider: "openai",
        model: "gpt-4o-mini",
        apiKeyEnv: "OPENAI_API_KEY",
      },
    });
    const before = workspace.auditEvents().length;
    expect(workspace.resolveAiExplain("allow")).toBe(false);
    const failed = workspace.aiExplainRequest();
    expect(failed?.errorText ?? "").toContain("AI settings changed");
    expect(failed?.retryable).toBe(false);
    expect(calls).toBe(0);
    expect(workspace.auditEvents().length).toBe(before);
    expect(workspace.auditEvents().some((event) => event.kind === "approval")).toBe(false);
    expect(workspace.resolveAiExplain("deny")).toBe(true);
    expect(workspace.aiExplainRequest()).toBeNull();

    // Changing only the task hint length is also surfaced as clipped in the
    // overlay request state.
    expect(
      api.ai.explain("demo", "s1", block.id, "t".repeat(200)),
    ).toBe("pending");
    expect(workspace.aiExplainRequest()?.taskTruncated).toBe(true);
    expect(workspace.aiExplainRequest()?.task.length).toBe(160);
    expect(workspace.resolveAiExplain("deny")).toBe(true);
  } finally {
    workspace.dispose();
  }
});
