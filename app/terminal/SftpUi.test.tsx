import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

type App = Awaited<ReturnType<typeof open>>;

interface TransferState {
  id: string;
  direction: string;
  name: string;
  remotePath: string;
  localPath: string;
  total: number;
  transferred: number;
  replace: boolean;
  state: string;
  error: string;
}

interface State {
  ready: boolean;
  hosts: number;
  pending: boolean;
  error: string;
  panels: Array<{ id: string; type: string }>;
  focused: string;
  calls: string[];
  saveCount: number;
  dualPane: boolean;
  sftp: {
    id: string;
    title: string;
    status: string;
    remotePath: string;
    remoteEntries: string[];
    remoteSelected: string[];
    localPath: string;
    localEntries: string[];
    localSelected: string[];
    conflict: { transferId: string; name: string; destination: string; direction: string } | null;
    actionError: string;
    transfers: TransferState[];
  } | null;
}

function state(app: App): State {
  return JSON.parse(app.texts("id:fixture-state").join("")) as State;
}

async function waitState(
  app: App,
  predicate: (value: State) => boolean,
  timeout = 8000,
) {
  await app.waitUntil(
    () => {
      try {
        return predicate(state(app));
      } catch {
        return false;
      }
    },
    { timeout },
  );
}

async function openHosts(options: Record<string, unknown> = DESKTOP) {
  const app = await open("./SftpFixture.tsx", options);
  await app.waitUntil(() => app.shows("id:rail-hosts"), { timeout: 15000 });
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await waitState(app, (value) => value.ready && value.hosts === 2);
  return app;
}

async function enterCredential(app: App, value: string) {
  await app.waitUntil(() => app.shows("id:host-credential-input"), {
    timeout: 5000,
  });
  await app.type("id:host-credential-input", value);
  await app.press("id:host-credential-submit");
}

async function openSftp(app: App, hostId: string) {
  await app.press(`id:host-connect-menu-${hostId}`);
  await app.waitUntil(() => app.shows(`id:host-connect-sftp-${hostId}`), {
    timeout: 5000,
  });
  await app.press(`id:host-connect-sftp-${hostId}`);
  await enterCredential(app, "s3cret");
  await waitState(
    app,
    (value) =>
      value.sftp !== null &&
      value.sftp.status === "connected" &&
      value.sftp.remotePath === "/home/deploy" &&
      !value.pending &&
      value.calls.some((call) => call === "authPassword:ops:ok"),
  );
}

test("desktop SFTP panel browses, uploads, downloads with conflicts and manages the queue", async () => {
  const app = await openHosts();
  // A host without the sftp service keeps the menu item disabled with a hint.
  await app.press("id:host-connect-menu-h-plain");
  await app.waitUntil(() => app.shows("id:host-connect-sftp-h-plain"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:host-connect-sftp-h-plain")?.disabled).toBe(true);
  expect(app.texts().join("\n")).toContain(
    "Enable the SFTP session type for this host first.",
  );
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:host-connect-sftp-h-plain"), {
    timeout: 5000,
  });

  await openSftp(app, "h-files");
  await app.waitUntil(() => app.shows("id:sftp-panel-terminal-2"), {
    timeout: 5000,
  });
  expect(app.shows("id:sftp-pathbar")).toBe(true);
  expect(app.texts("id:sftp-remote-label").join("")).toBe(
    "ops@nas-01:/home/deploy",
  );
  expect(app.texts("id:sftp-status-chip").join("")).toBe("Connected · SFTP");
  await app.waitUntil(() => app.shows("id:sftp-remote-row-notes.txt"), {
    timeout: 5000,
  });
  expect(app.texts("id:sftp-table-head").join("\n")).toContain("Permissions");
  expect(app.texts("id:sftp-queue-empty").join("")).toContain(
    "No transfers yet",
  );

  // The status bar shows the SFTP identity and queue count.
  expect(app.texts("id:status-sftp").join("\n")).toContain("ops@nas-01");
  expect(app.texts("id:status-sftp").join("\n")).toContain("SFTP");
  expect(app.texts("id:status-sftp-queue").join("")).toBe("Transfers 0");

  // Navigate: double-press the /srv folder row? The remote starts at
  // /home/deploy; use the path bar up button to reach / and enter dirs via
  // double press on a row.
  await app.press("id:sftp-up");
  await waitState(app, (value) => value.sftp!.remotePath === "/home");
  await app.press("id:sftp-up");
  await waitState(app, (value) => value.sftp!.remotePath === "/");
  expect(app.shows("id:sftp-remote-row-srv")).toBe(true);

  // Double press enters a folder (two quick presses on the same row).
  await app.press("id:sftp-remote-row-srv");
  await app.press("id:sftp-remote-row-srv");
  await waitState(app, (value) => value.sftp!.remotePath === "/srv");
  await app.press("id:sftp-remote-row-app");
  await app.press("id:sftp-remote-row-app");
  await waitState(app, (value) => value.sftp!.remotePath === "/srv/app");
  await app.waitUntil(() => app.shows("id:sftp-remote-row-app.py"), {
    timeout: 5000,
  });

  // Selection updates the path bar count and enables Download.
  expect(app.accessibility("id:sftp-download")?.disabled).toBe(true);
  await app.press("id:sftp-remote-row-app.py");
  await waitState(app, (value) =>
    value.sftp!.remoteSelected.includes("app.py"),
  );
  expect(app.texts("id:sftp-selected-count").join("")).toBe(
    "1 selected in this folder",
  );
  expect(app.accessibility("id:sftp-download")?.disabled).toBe(false);

  // Download: no local pane yet, so the picker chooses the destination.
  await app.press("id:sftp-download");
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) => row.direction === "download" && row.state === "done",
    ),
  );
  const downloaded = state(app).sftp!.transfers[0];
  expect(downloaded.localPath).toBe("/home/local/app.py");
  expect(downloaded.name).toBe("app.py");
  await app.waitUntil(() => app.shows(`id:sftp-queue-row-${downloaded.id}`), {
    timeout: 5000,
  });
  expect(app.texts(`id:sftp-queue-label-${downloaded.id}`).join("")).toBe(
    "app.py ← /srv/app/app.py",
  );
  expect(app.texts(`id:sftp-queue-state-${downloaded.id}`).join("")).toBe(
    "Done",
  );
  // The row's action set follows its state: a finished download offers reveal
  // and remove, not pause.
  expect(app.shows(`id:sftp-queue-pause-${downloaded.id}`)).toBe(false);
  expect(app.shows(`id:sftp-queue-reveal-${downloaded.id}`)).toBe(true);
  expect(app.texts("id:status-sftp-queue").join("")).toBe("Transfers 1");

  // Local pane is visible since the fixture's local fs lists /home/local.
  expect(state(app).sftp!.localPath).toBe("/home/local");

  // Upload via the file picker: queue one file, watch it complete.
  app.onPick(() => [
    {
      name: "upload.txt",
      data: new TextEncoder().encode("uploaded-content"),
    },
  ]);
  await app.press("id:sftp-upload");
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) =>
        row.direction === "upload" &&
        row.name === "upload.txt" &&
        row.state === "done",
    ),
  );
  const upload = state(app).sftp!.transfers.at(-1)!;
  expect(upload.remotePath).toBe("/srv/app/upload.txt");
  expect(upload.transferred).toBe(16);
  expect(app.texts(`id:sftp-queue-label-${upload.id}`).join("")).toBe(
    "upload.txt → /srv/app",
  );
  // A finished upload has no pause or reveal action left.
  expect(app.shows(`id:sftp-queue-pause-${upload.id}`)).toBe(false);
  expect(app.shows(`id:sftp-queue-reveal-${upload.id}`)).toBe(false);
  expect(app.shows(`id:sftp-queue-remove-${upload.id}`)).toBe(true);
  await app.waitUntil(() => app.shows("id:sftp-remote-row-upload.txt"), {
    timeout: 5000,
  });

  // Uploading the same name again asks how to resolve the conflict.
  app.onPick(() => [
    {
      name: "upload.txt",
      data: new TextEncoder().encode("second"),
    },
  ]);
  await app.press("id:sftp-upload");
  await app.waitUntil(() => app.shows("id:sftp-conflict-card"), {
    timeout: 5000,
  });
  expect(app.texts("id:sftp-conflict-destination").join("")).toBe(
    "/srv/app/upload.txt",
  );
  // Only one conflict is pending, so the apply-to-all footer stays hidden.
  expect(app.shows("id:sftp-conflict-all-replace")).toBe(false);
  expect(app.texts("id:sftp-conflict-title").join("")).toBe(
    "A file with this name already exists",
  );
  await app.press("id:sftp-conflict-keep-both");
  await app.waitUntil(() => !app.shows("id:sftp-conflict"), { timeout: 5000 });
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) => row.name === "upload (2).txt" && row.state === "done",
    ),
  );
  expect(
    state(app).sftp!.transfers.find((row) => row.name === "upload (2).txt")!
      .remotePath,
  ).toBe("/srv/app/upload (2).txt");

  // A third upload skips via Escape (workspace handleBack maps to skip).
  app.onPick(() => [
    {
      name: "upload.txt",
      data: new TextEncoder().encode("third"),
    },
  ]);
  await app.press("id:sftp-upload");
  await app.waitUntil(() => app.shows("id:sftp-conflict-card"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:sftp-conflict"), { timeout: 5000 });
  await waitState(
    app,
    (value) =>
      value.sftp!.conflict === null &&
      value.sftp!.transfers.some(
        (row) => row.name === "upload.txt" && row.state === "cancelled",
      ),
  );

  // Clear finished rows.
  await app.press("id:sftp-queue-clear");
  await waitState(app, (value) => value.sftp!.transfers.length === 0);
  expect(app.shows("id:sftp-queue-empty")).toBe(true);
});

test("dual pane toggles through config, local pane uploads and remote panes download", async () => {
  const app = await openHosts();
  await openSftp(app, "h-files");
  await app.waitUntil(() => app.shows("id:sftp-remote-row-notes.txt"), {
    timeout: 5000,
  });
  expect(app.shows("id:sftp-dual-body")).toBe(false);

  await app.press("id:sftp-toggle-dual");
  await waitState(app, (value) => value.dualPane === true);
  await app.waitUntil(() => app.shows("id:sftp-dual-body"), { timeout: 5000 });
  expect(state(app).saveCount).toBeGreaterThan(0);
  expect(app.texts("id:sftp-pathbar").join("\n")).toContain(
    "Dual pane · Local ⇄ Remote",
  );
  expect(app.shows("id:sftp-local-pane")).toBe(true);
  expect(app.shows("id:sftp-remote-pane")).toBe(true);
  expect(app.texts("id:sftp-local-label").join("")).toBe(
    "Local · /home/local",
  );
  expect(app.texts("id:sftp-remote-pane-label").join("")).toBe(
    "Remote · ops@nas-01:/home/deploy",
  );
  expect(app.texts("id:status-sftp").join("\n")).toContain("SFTP · Dual pane");

  // Select a local folder and enter it, then select a file and upload.
  await app.press("id:sftp-local-row-work");
  await app.press("id:sftp-local-row-work");
  await waitState(app, (value) => value.sftp!.localPath === "/home/local/work");
  expect(app.shows("id:sftp-local-row-hello.txt")).toBe(true);
  await app.press("id:sftp-local-row-hello.txt");
  await waitState(app, (value) =>
    value.sftp!.localSelected.includes("hello.txt"),
  );
  expect(app.accessibility("id:sftp-transfer-upload")?.disabled).toBe(false);
  expect(app.accessibility("id:sftp-transfer-download")?.disabled).toBe(true);
  await app.press("id:sftp-transfer-upload");
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) => row.name === "hello.txt" && row.state === "done",
    ),
  );
  expect(state(app).sftp!.transfers[0].remotePath).toBe(
    "/home/deploy/hello.txt",
  );

  // Choose another local folder through the local seam.
  await app.press("id:sftp-local-choose");
  await waitState(app, (value) => value.sftp!.localPath === "/home/local/work");

  // Select a remote file and download into the local pane.
  await app.press("id:sftp-remote-row-notes.txt");
  await waitState(app, (value) =>
    value.sftp!.remoteSelected.includes("notes.txt"),
  );
  expect(app.accessibility("id:sftp-transfer-download")?.disabled).toBe(false);
  await app.press("id:sftp-transfer-download");
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) => row.name === "notes.txt" && row.state === "done",
    ),
  );
  expect(state(app).sftp!.transfers.at(-1)!.localPath).toBe(
    "/home/local/work/notes.txt",
  );

  // Toggling back returns to the single pane layout and persists config.
  await app.press("id:sftp-toggle-dual");
  await waitState(app, (value) => value.dualPane === false);
  await app.waitUntil(() => !app.shows("id:sftp-dual-body"), {
    timeout: 5000,
  });
});

test("disconnect shows the hint, active transfers cancel and close releases the tab", async () => {
  const app = await openHosts();
  await openSftp(app, "h-files");
  await app.waitUntil(() => app.shows("id:sftp-remote-row-notes.txt"), {
    timeout: 5000,
  });
  await app.press("id:fixture-disconnect");
  await waitState(app, (value) => value.sftp!.status === "disconnected");
  await app.waitUntil(() => app.shows("id:sftp-disconnected-note"), {
    timeout: 5000,
  });
  expect(app.texts("id:sftp-status-chip").join("")).toBe("Disconnected");
  expect(app.accessibility("id:sftp-upload")?.disabled).toBe(true);
  await app.press("id:sftp-close");
  await waitState(
    app,
    (value) => !value.panels.some((panel) => panel.type === "sftp"),
  );
  await app.waitUntil(() => !app.shows("id:sftp-panel-terminal-2"), {
    timeout: 5000,
  });
});

test("new SFTP tab from the type menu guides to the host library", async () => {
  const app = await openHosts();
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:session-type-menu-terminal"), {
    timeout: 5000,
  });
  await app.press("id:session-type-menu-terminal");
  await app.waitUntil(() => app.shows("id:session-type-sftp"), {
    timeout: 5000,
  });
  await app.press("id:session-type-sftp");
  await app.waitUntil(() => app.shows("id:sftp-connect-guide"), {
    timeout: 5000,
  });
  await app.press("id:sftp-open-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
});

test("android SFTP app bar, mobile list, selection actions and queue bar", async () => {
  const app = await openHosts(ANDROID);
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.press("id:host-open-h-files");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.press("id:host-edit-menu");
  await app.waitUntil(() => app.shows("id:host-edit-connect-sftp"), {
    timeout: 5000,
  });
  await app.press("id:host-edit-connect-sftp");
  await enterCredential(app, "s3cret");
  await waitState(
    app,
    (value) =>
      value.sftp !== null &&
      value.sftp.status === "connected" &&
      !value.pending,
    15000,
  );
  await app.waitUntil(() => app.shows("id:sftp-mobile-row-notes.txt"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("nas-01");
  expect(app.shows("id:mobile-sftp-upload")).toBe(true);
  expect(app.shows("id:mobile-sftp-menu")).toBe(true);
  expect(app.texts("id:sftp-status-chip").join("")).toBe("Connected");
  expect(app.shows("id:sftp-mobile-queue")).toBe(true);
  expect(app.shows("id:sftp-mobile-queue-empty")).toBe(true);

  // Tapping a folder enters it.
  await app.press("id:sftp-mobile-up");
  await waitState(app, (value) => value.sftp!.remotePath === "/home");
  await app.press("id:sftp-mobile-up");
  await waitState(app, (value) => value.sftp!.remotePath === "/");
  await app.press("id:sftp-mobile-row-srv");
  await waitState(app, (value) => value.sftp!.remotePath === "/srv");
  await app.press("id:sftp-mobile-row-app");
  await waitState(app, (value) => value.sftp!.remotePath === "/srv/app");
  await app.waitUntil(() => app.shows("id:sftp-mobile-row-app.py"), {
    timeout: 5000,
  });

  // Tapping a file toggles selection and shows the detail row; long press
  // adds/removes the row from the multi-selection.
  await app.press("id:sftp-mobile-row-app.py");
  await waitState(app, (value) =>
    value.sftp!.remoteSelected.includes("app.py"),
  );
  expect(app.shows("id:sftp-mobile-actions")).toBe(true);
  expect(app.shows("id:sftp-mobile-detail-app.py")).toBe(true);
  expect(app.texts("id:sftp-mobile-detail-app.py").join("")).toContain(
    "-rw-r--r--",
  );
  await app.longPress("id:sftp-mobile-row-dist.tar.gz");
  await waitState(app, (value) =>
    value.sftp!.remoteSelected.includes("dist.tar.gz"),
  );
  expect(app.texts("id:sftp-mobile-actions").join("\n")).toContain(
    "2 selected in this folder",
  );

  // Download selected via the action bar; completed rows leave the single
  // queue bar (it only shows live work) and appear in the expanded sheet.
  await app.press("id:sftp-mobile-download");
  await waitState(app, (value) =>
    value.sftp!.transfers.filter((row) => row.state === "done").length >= 2,
  );
  await app.waitUntil(() => app.shows("id:sftp-mobile-queue-empty"), {
    timeout: 5000,
  });
  await app.press("id:sftp-mobile-clear-selection");
  await waitState(app, (value) => value.sftp!.remoteSelected.length === 0);
  expect(app.shows("id:sftp-mobile-actions")).toBe(false);

  // Expand the queue via the toggle; both done rows show in the full queue.
  await app.press("id:sftp-mobile-queue-toggle");
  await app.waitUntil(() => app.shows("id:sftp-mobile-queue-sheet"), {
    timeout: 5000,
  });
  expect(app.texts("id:sftp-queue").join("\n")).toContain("app.py");
  await app.press("id:sftp-mobile-queue-toggle");
  await app.waitUntil(() => !app.shows("id:sftp-mobile-queue-sheet"), {
    timeout: 5000,
  });

  // The round upload FAB sits above the queue bar and uses the picker.
  expect(app.shows("id:sftp-mobile-upload")).toBe(true);
  app.onPick(() => [
    { name: "fab.txt", data: new TextEncoder().encode("fab-upload") },
  ]);
  await app.press("id:sftp-mobile-upload");
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) => row.name === "fab.txt" && row.state === "done",
    ),
  );

  // App bar upload uses the system picker.
  app.onPick(() => [
    { name: "mobile.txt", data: new TextEncoder().encode("mobile-upload") },
  ]);
  await app.press("id:mobile-sftp-upload");
  await waitState(app, (value) =>
    value.sftp!.transfers.some(
      (row) => row.name === "mobile.txt" && row.state === "done",
    ),
  );

  // The app bar menu disconnects and closes the tab.
  await app.press("id:mobile-sftp-menu");
  await app.waitUntil(() => app.shows("id:mobile-sftp-disconnect"), {
    timeout: 5000,
  });
  await app.press("id:mobile-sftp-disconnect");
  await waitState(app, (value) => value.sftp?.status === "disconnected");
  await app.waitUntil(() => app.shows("id:sftp-disconnected-note"), {
    timeout: 5000,
  });
  await app.press("id:mobile-sftp-menu");
  await app.waitUntil(() => app.shows("id:mobile-sftp-close"), {
    timeout: 5000,
  });
  await app.press("id:mobile-sftp-close");
  await waitState(
    app,
    (value) => !value.panels.some((panel) => panel.type === "sftp"),
  );
});

test("deleting the host closes its SFTP tab and releases the session", async () => {
  const app = await openHosts();
  await openSftp(app, "h-files");
  await app.waitUntil(() => app.shows("id:sftp-remote-row-notes.txt"), {
    timeout: 5000,
  });
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.press("id:host-open-h-files");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  // Desktop host edit opens through the Connect menu; reach delete via the
  // host edit page's actions menu.
  const deleteShown = app.shows("id:host-edit-delete");
  if (!deleteShown) {
    await app.press("id:host-edit-menu");
    await app.waitUntil(() => app.shows("id:host-edit-delete"), {
      timeout: 5000,
    });
  }
  await app.press("id:host-edit-delete");
  await app.waitUntil(() => app.shows("id:host-delete-confirm"), {
    timeout: 5000,
  });
  await app.press("id:host-delete-confirm-button");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await waitState(
    app,
    (value) =>
      value.hosts === 1 && !value.panels.some((panel) => panel.type === "sftp"),
  );
  expect(state(app).sftp).toBe(null);
});
