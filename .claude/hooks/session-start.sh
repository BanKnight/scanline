#!/usr/bin/env bash
# SessionStart hook — 把 docs/handoff/current.md 作为 additionalContext 注入
# 触发：startup / resume / clear / compact（省略 matcher = 全部 SessionStart）
# stdout 即注入到 Claude 的上下文；对缺失文件容错。
set -uo pipefail
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
CURRENT="$ROOT/docs/handoff/current.md"

echo "<onboarding>"
echo "# Scanline session 恢复"
echo "（来源：SessionStart hook 自动注入 handoff）"
echo
if [ -f "$CURRENT" ]; then
  echo "## docs/handoff/current.md"
  cat "$CURRENT"
else
  echo "## docs/handoff/current.md（尚不存在——首次启动或尚未 /handoff save）"
fi
echo
echo "## 提醒"
echo "- 守 AGENTS.md 全局底线；开干前看 docs/gtd/next-actions.md，现状看 docs/STATUS.md。"
echo "- 到达里程碑、阶段收尾或感知将 compact 时，主动 /handoff save；变更记 docs/changelog.md。"
echo "</onboarding>"
