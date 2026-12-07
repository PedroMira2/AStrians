Option Explicit
Dim fso, shell, baseDir, exePath
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = fso.BuildPath(fso.BuildPath(baseDir, "Windows"), "Instalar AStrians Nexus.exe")

If Not fso.FileExists(exePath) Then
  MsgBox "Instalador nao encontrado em: " & exePath, vbCritical, "AStrians Nexus - Instalador"
  WScript.Quit 1
End If

On Error Resume Next
shell.CurrentDirectory = fso.GetParentFolderName(exePath)
shell.Run """" & exePath & """ --installer", 1, False
If Err.Number <> 0 Then
  MsgBox "Nao foi possivel abrir o instalador (" & Err.Description & "). Abra manualmente: " & exePath, vbCritical, "AStrians Nexus - Instalador"
  WScript.Quit 1
End If
On Error GoTo 0
