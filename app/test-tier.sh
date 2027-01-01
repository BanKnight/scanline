#!/bin/sh
# Scanline test tiers (M4): fast / normal / robust.
#
# Usage (from app/, with RUSTC/PATH configured as in dev-loop):
#   ./test-tier.sh fast [extra paths or nsh test args...]
#   ./test-tier.sh normal [extra nsh test args...]
#   ./test-tier.sh robust [extra nsh test args...]
#
# fast   : nsh check + unit/pure-logic test files (no app-opening *Ui tests and
#          no known slow integration files); extra paths can add the one UI
#          test file touched by the current change.
# normal : nsh check + nsh build + full headless suite (what commit requires).
# robust : normal + --retry 1 + Linux GTK visual capture (milestone exit).
set -eu

tier="${1:-normal}"
if [ "$#" -gt 0 ]; then shift; fi

case "$tier" in
  fast)
    files=$(
      find . \
        \( -type d \( -name '.nsh' -o -name '.visual' -o -name 'node_modules' -o -name 'target' \) -prune \) -o \
        \( -type f \( -name '*.test.ts' -o -name '*.test.tsx' \) -print \) \
        | sed 's|^\./||' \
        | grep -Ev 'Ui\.test\.tsx$' \
        | grep -Ev '^(App\.test\.tsx|terminal/(MobileLayout|Workspace|TerminalWrite|TrustRuleRequest|Latency|Settings|HistoryStorage|AgentBlocks|Clipboard|PluginExec|Scrollback)\.test\.tsx|vault/sshKey\.test\.ts)$'
    )
    nsh check
    # Paths are fixed, space-free test files; extra "$@" appends targeted files/flags.
    # shellcheck disable=SC2086
    exec nsh test $files "$@"
    ;;
  normal)
    nsh check
    nsh build
    exec nsh test "$@"
    ;;
  robust)
    nsh check
    nsh build
    nsh test --retry 1 "$@"
    if command -v xvfb-run >/dev/null 2>&1; then
      xvfb-run -a -s "-screen 0 1440x900x24 -extension GLX" \
        nsh test .visual/Capture.test.tsx --target linux --headless
    else
      echo "test-tier: xvfb-run not found; skipped GTK visual capture" >&2
    fi
    ;;
  *)
    echo "usage: $0 fast|normal|robust [nsh test args...]" >&2
    exit 2
    ;;
esac
