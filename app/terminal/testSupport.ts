import { open as openBase, type OpenOptions } from "nsh/test";

/**
 * Opens an app for a terminal UI test.
 *
 * NSH 0.12 gives every headless test app its own `process.dataDir`, so
 * `ShellIntegration.writeBashRc` succeeds and bash starts with the OSC 133
 * integration rc: the shell emits real block markers around every typed
 * command. These UI tests inject synthetic OSC 133 markers with `printf`
 * (to cover exit codes, forged commands and running blocks), so they stand in
 * for the rc writer with `null` (as a host without a data directory) and keep
 * the pre-0.12 headless shell behavior. Real bash integration is covered by
 * `terminal/Blocks.test.tsx` and the visual captures.
 */
export function open(entry: string, options: OpenOptions = {}) {
  return openBase(entry, {
    ...options,
    modules: {
      "scanline-native": { "ShellIntegration.writeBashRc": () => null },
      ...(options.modules ?? {}),
    },
  });
}
