' Double-click to open the Ergon dashboard (starts it first if needed). No console window.
' Template: install.sh fills in the install path and WSL distro and copies this to %LOCALAPPDATA%\Ergon.
Set sh = CreateObject("WScript.Shell")
' Start the server inside WSL and wait for it; the browser is opened from Windows so it cannot be cut off when WSL exits.
rc = sh.Run("wsl.exe -d @DISTRO@ -e @ROOT@/launch/ergon-open.sh --no-browser", 0, True)
If rc = 0 Then
  CreateObject("Shell.Application").ShellExecute "http://localhost:3040"
Else
  MsgBox "The Ergon dashboard did not start. See ~/.ergon/dashboard.log in WSL.", 48, "Ergon"
End If
