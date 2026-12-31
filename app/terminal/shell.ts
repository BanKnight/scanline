import { platform } from "nsh";
import { ShellIntegration } from "scanline-native";

import { validateShellSetting } from "../settings/config";

export interface ShellCommand {
  program: string;
  args: string[];
  env: Record<string, string>;
}

/**
 * Bash startup file that loads the user's own interactive configuration and
 * then installs OSC 133 marks: A (prompt start), B (end of prompt, command
 * input begins), C (command execution begins) and D with the exit code.
 *
 * D is emitted before the user's `PROMPT_COMMAND` runs and A after it, so the
 * user's prompt hook output stays outside command blocks and prompt text.
 * Both scalar and array (`PROMPT_COMMAND=(...)`) forms are preserved.
 */
export const BASH_INTEGRATION_RC = `# Scanline shell integration (bash): OSC 133 command marks.
if [ -f "$HOME/.bashrc" ]; then
  . "$HOME/.bashrc"
fi
__scanline_user_prompt_command=""
__scanline_user_prompt_array=()
case "$(declare -p PROMPT_COMMAND 2>/dev/null)" in
  "declare -a"*) __scanline_user_prompt_array=("\${PROMPT_COMMAND[@]}") ;;
  *) __scanline_user_prompt_command=\${PROMPT_COMMAND-} ;;
esac
__scanline_seen=0
__scanline_mark_prompt() {
  case "\${PS1-}" in
    *'\\[\\033]133;B\\007\\]'*) ;;
    *) PS1="\${PS1-}"'\\[\\033]133;B\\007\\]' ;;
  esac
}
__scanline_precmd() {
  local ec=$?
  local had=$__scanline_seen
  __scanline_seen=1
  if [ "$had" = 1 ]; then
    printf '\\033]133;D;%s\\007' "$ec"
  fi
  local entry
  if [ "\${#__scanline_user_prompt_array[@]}" -gt 0 ]; then
    for entry in "\${__scanline_user_prompt_array[@]}"; do
      (exit "$ec")
      eval "$entry"
    done
  elif [ -n "$__scanline_user_prompt_command" ]; then
    (exit "$ec")
    eval "$__scanline_user_prompt_command"
  fi
  __scanline_mark_prompt
  printf '\\033]133;A\\007'
}
# unset first so an array PROMPT_COMMAND becomes a scalar: assigning to an
# array variable keeps its type and would leave user entries running after
# our precmd (overwriting the PS1 B marker).
unset PROMPT_COMMAND
PROMPT_COMMAND=__scanline_precmd
__scanline_mark_prompt
if [ -n "\${PS0-}" ]; then
  PS0=$'\\033]133;C\\007'"$PS0"
else
  PS0=$'\\033]133;C\\007'
fi
`;

/** The bash integration script (also used by tests and diagnostics). */
export function bashIntegrationRc(): string {
  return BASH_INTEGRATION_RC;
}

/**
 * Builds a memoized rc loader over `write`. A rejected write resets the
 * cache so a later session retries instead of permanently caching `null`;
 * a successful `null` (no data directory) stays cached. Exported for tests.
 */
export function createBashRcLoader(
  write: (script: string) => string | null,
): () => Promise<string | null> {
  let request: Promise<string | null> | null = null;
  return () => {
    if (request !== null) return request;
    let pending: Promise<string | null>;
    pending = Promise.resolve()
      .then(() => write(BASH_INTEGRATION_RC))
      .catch((cause) => {
        console.warn("shell integration rc:", cause);
        if (request === pending) request = null;
        return null;
      });
    request = pending;
    return pending;
  };
}

const loadBashRc = createBashRcLoader((script) =>
  ShellIntegration.writeBashRc(script),
);

/**
 * Writes the bash integration rc file under the app data directory and
 * returns its path, or `null` when the host has no data directory. The
 * native module creates private (0700/0600) files atomically; TSX needs no
 * `fs.write` capability. The promise is cached for the process so opening
 * several sessions does not repeat the native call; a failure resets it so
 * a later session can retry.
 */
export function ensureBashIntegrationRc(): Promise<string | null> {
  return loadBashRc();
}

/**
 * Picks the shell for this platform, or `custom` when `[terminal] shell` is
 * set. On Linux bash gets the OSC 133 integration rc file when the data
 * directory is writable; otherwise (and on zsh/PowerShell for now) the shell
 * starts with its normal startup files and the terminal still works without
 * command blocks. The program is passed as argv[0] to the PTY spawn, never
 * through a shell; an invalid custom value falls back to the default.
 */
export async function prepareShell(custom: string | null = null): Promise<ShellCommand> {
  const env = { TERM: "xterm-256color", COLORTERM: "truecolor" };
  if (custom !== null) {
    const validated = validateShellSetting(custom);
    if (validated.ok) {
      const program = validated.value;
      if (platform.os === "windows") {
        return { program, args: [], env };
      }
      if (
        platform.os === "linux" &&
        (program === "bash" || program === "/bin/bash")
      ) {
        const rc = await ensureBashIntegrationRc();
        if (rc !== null) {
          return { program, args: ["--rcfile", rc, "-i"], env };
        }
      }
      return { program, args: ["-l"], env };
    }
  }
  if (platform.os === "windows") {
    return { program: "powershell.exe", args: ["-NoLogo"], env };
  }
  if (platform.os === "macos") {
    return { program: "/bin/zsh", args: ["-l"], env };
  }
  const rc = await ensureBashIntegrationRc();
  if (rc !== null) {
    return { program: "/bin/bash", args: ["--rcfile", rc, "-i"], env };
  }
  return { program: "/bin/bash", args: ["-l"], env };
}
