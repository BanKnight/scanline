import { expect, test } from "nsh/test";

import { TerminalWorkspace } from "./workspace";

interface ReportShape {
  kind: string;
  version: number;
  generatedAt: number;
  profile: {
    layers: {
      id: string;
      kind: string;
      label: string;
      extensions: { id: string; enabled?: boolean; settingKeys: string[] }[];
    }[];
    extensions: {
      id: string;
      enabled: boolean;
      enabledBy: string;
      lastLayer: string;
      layers: string[];
      settingKeys: string[];
    }[];
    conflicts: { layerId: string; extensionId: string; kind: string }[];
  };
  services: { name: string; owner: string; state: string; inject: string[] }[];
  events: { event: string; owner: string }[];
  commands: { id: string; owner: string }[];
  ui: { slot: string; id: string; owner: string }[];
  settings: { owner: string; key: string }[];
  extensions: {
    id: string;
    source: string;
    version: string;
    trusted: boolean;
    state: string;
    error?: string;
  }[];
  diagnostics: { at: number; level: string; owner: string; message: string }[];
}

function parseReport(workspace: TerminalWorkspace, now: number): ReportShape {
  return JSON.parse(workspace.compositionReport(now)) as ReportShape;
}

test("composition report derives profile layers and runtime composition without values", async () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  try {
    workspace.extensionManager.register({
      id: "demo",
      version: "1.2.3",
      activate(api) {
        api.commands.register("demo", {
          id: "demo.run",
          title: "Demo",
          run() {},
        });
        api.ui.slot("demo", "status.left", {
          id: "demo.badge",
          data: { label: "Demo" },
        });
        api.events.on("demo", "block/finish", () => {});
        api.settings.register("demo", {
          key: "token",
          label: { en: "Token" },
          kind: "secret",
        });
        api.settings.set("demo", "token", "SECRET_SETTING_VALUE");
        api.services.provide("demo", "demo.service", { ok: true });
        api.diagnostics.report("demo", "demo warning", "warn");
      },
    });
    expect(await workspace.extensionManager.enable("demo")).toBe(true);

    const running = parseReport(workspace, 4321);
    expect(running.generatedAt).toBe(4321);
    expect(running.profile.layers.map((layer) => layer.kind)).toEqual([
      "base",
      "user",
      "workspace",
    ]);
    const baseIds = running.profile.layers[0]!.extensions.map((entry) => entry.id);
    expect(baseIds).toContain("core");
    expect(baseIds).toContain("demo");
    expect(running.profile.layers[1]!.extensions).toEqual([]);
    expect(running.profile.layers[2]!.extensions).toEqual([]);
    expect(running.profile.conflicts).toEqual([]);
    const resolvedDemo = running.profile.extensions.find(
      (entry) => entry.id === "demo",
    );
    expect(resolvedDemo).toEqual({
      id: "demo",
      enabled: true,
      enabledBy: "base",
      lastLayer: "base",
      layers: ["base"],
      settingKeys: [],
    });
    expect(
      running.profile.extensions.some(
        (entry) => entry.id === "core" && entry.enabled,
      ),
    ).toBe(true);

    expect(
      running.services.some(
        (service) => service.name === "demo.service" && service.owner === "demo",
      ),
    ).toBe(true);
    expect(running.events).toContainEqual({
      event: "block/finish",
      owner: "demo",
    });
    expect(running.commands).toContainEqual({ id: "demo.run", owner: "demo" });
    expect(running.ui).toContainEqual({
      slot: "status.left",
      id: "demo.badge",
      owner: "demo",
    });
    expect(running.settings).toContainEqual({ owner: "demo", key: "token" });
    expect(
      running.extensions.some(
        (entry) =>
          entry.id === "demo" &&
          entry.source === "host" &&
          entry.version === "1.2.3" &&
          entry.state === "running",
      ),
    ).toBe(true);
    expect(
      running.extensions.some(
        (entry) => entry.id === "core" && entry.trusted && entry.state === "running",
      ),
    ).toBe(true);
    expect(
      running.diagnostics.some(
        (entry) => entry.owner === "demo" && entry.message === "demo warning",
      ),
    ).toBe(true);

    // Setting values and secrets never reach the exported report.
    expect(workspace.compositionReport(4321)).not.toContain("SECRET_SETTING_VALUE");

    // Disabling the extension shows up as a user-layer override while the
    // base bundle still declares it; runtime contributions roll back.
    expect(await workspace.extensionManager.disable("demo")).toBe(true);
    const disabled = parseReport(workspace, 4322);
    expect(disabled.profile.layers[1]!.extensions).toEqual([
      { id: "demo", enabled: false, settingKeys: [] },
    ]);
    const resolvedAfter = disabled.profile.extensions.find(
      (entry) => entry.id === "demo",
    );
    expect(resolvedAfter?.enabled).toBe(false);
    expect(resolvedAfter?.enabledBy).toBe("user");
    expect(resolvedAfter?.layers).toEqual(["base", "user"]);
    expect(
      disabled.extensions.some(
        (entry) => entry.id === "demo" && entry.state === "disabled",
      ),
    ).toBe(true);
    expect(
      disabled.services.some((service) => service.owner === "demo"),
    ).toBe(false);
    expect(disabled.commands.some((command) => command.owner === "demo")).toBe(false);
    expect(disabled.events.some((event) => event.owner === "demo")).toBe(false);
    expect(disabled.ui.some((entry) => entry.owner === "demo")).toBe(false);
  } finally {
    workspace.dispose();
  }
  // Disposed workspaces refuse the clipboard export.
  expect(workspace.exportCompositionDiagnostics()).toBe(false);
});
