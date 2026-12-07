Option Explicit
Dim fso, shell, baseDir, psScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = fso.BuildPath(fso.BuildPath(baseDir, "resources"), "windows-installer-wizard.ps1")

If Not fso.FileExists(psScript) Then
  MsgBox "Assistente grafico nao encontrado: " & psScript, vbCritical, "AStrians Nexus - Instalador"
  WScript.Quit 1
End If

cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File """ & psScript & """"
shell.Run cmd, 0, False
