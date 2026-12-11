#!/usr/bin/env bash
# Symlink the ergon skill, agents and CLI into ~/.claude and ~/.local/bin. Idempotent.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p ~/.claude/skills ~/.claude/agents ~/.local/bin ~/.ergon/runs
link() { # src dst
  if [ -e "$2" ] && [ ! -L "$2" ]; then echo "refusing to replace non-symlink $2" >&2; exit 1; fi
  ln -sfn "$1" "$2"; echo "linked $2 -> $1"
}
link "$ROOT/skills/ergon" ~/.claude/skills/ergon
for a in "$ROOT"/agents/ergon-*.md; do link "$a" ~/.claude/agents/"$(basename "$a")"; done
chmod +x "$ROOT/bin/ergon"
link "$ROOT/bin/ergon" ~/.local/bin/ergon
link "$ROOT/bin/ergon" ~/.local/bin/jf   # short legacy alias
# WSL: create an "Ergon" shortcut on the Windows Desktop. The shortcut runs a small hidden launcher script
# (no console window) that lives under %LOCALAPPDATA%\Ergon, generated here with this checkout's path.
if [ -n "${WSL_DISTRO_NAME:-}" ] && command -v powershell.exe >/dev/null 2>&1; then
  chmod +x "$ROOT/launch/ergon-open.sh"
  ps() { (cd /mnt/c && powershell.exe -NoProfile -Command "$1" 2>/dev/null | tr -d '\r'); }
  WIN_DESKTOP="$(ps "[Environment]::GetFolderPath('Desktop')")"
  WIN_APPDATA="$(ps '$env:LOCALAPPDATA')"
  if [ -n "$WIN_DESKTOP" ] && [ -n "$WIN_APPDATA" ]; then
    APPDIR="$(wslpath -u "$WIN_APPDATA")/Ergon"; mkdir -p "$APPDIR"
    sed -e "s#@ROOT@#$ROOT#g" -e "s#@DISTRO@#$WSL_DISTRO_NAME#g" "$ROOT/launch/Ergon.vbs" > "$APPDIR/Ergon.vbs"
    ps "\$s = (New-Object -ComObject WScript.Shell).CreateShortcut('$WIN_DESKTOP\\Ergon.lnk'); \$s.TargetPath = \"\$env:SystemRoot\\System32\\wscript.exe\"; \$s.Arguments = '\"$WIN_APPDATA\\Ergon\\Ergon.vbs\"'; \$s.WorkingDirectory = '$WIN_APPDATA\\Ergon'; \$s.IconLocation = \"\$env:SystemRoot\\System32\\shell32.dll,13\"; \$s.Description = 'Open the Ergon dashboard'; \$s.Save()" >/dev/null
    echo "desktop shortcut: $WIN_DESKTOP\\Ergon.lnk"
  else echo "note: could not find the Windows Desktop; skipped the shortcut"; fi
fi
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "note: add ~/.local/bin to PATH";; esac
echo "done. Restart Claude Code so the new agents are registered, then: /ergon CORE-1234"
