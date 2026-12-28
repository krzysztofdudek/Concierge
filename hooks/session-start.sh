#!/bin/sh
# $1 names the program, because each one reads another JSON envelope; Codex takes Claude's.

command -v concierge >/dev/null 2>&1 ||
  [ -x "$HOME/.oma/bin/concierge" ] ||
  [ -x "$HOME/.local/bin/concierge" ] ||
  exit 0

line='A signed-in browser stands here: concierge. For a page without an API, or one behind a sign-in, open the skill concierge.'

case "$1" in
  copilot) printf '{"additionalContext":"%s"}\n' "$line" ;;
  cursor) printf '{"additional_context":"%s"}\n' "$line" ;;
  antigravity) printf '{"injectSteps":[{"systemMessage":{"systemMessage":"%s"}}]}\n' "$line" ;;
  *) printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "$line" ;;
esac
exit 0
