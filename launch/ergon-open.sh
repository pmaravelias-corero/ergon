#!/usr/bin/env bash
# Starts the Ergon dashboard if needed and opens it in the browser. Used by the double-click launchers.
# A launcher shell is not interactive, so node (nvm) and ~/.local/bin may not be on PATH yet.
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
export PATH="$HOME/.local/bin:$PATH"
exec "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../bin/ergon" open "$@"
