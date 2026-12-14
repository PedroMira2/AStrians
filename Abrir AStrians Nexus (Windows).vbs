Option Explicit
Dim fso, shell, baseDir, exePath
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = fso.BuildPath(baseDir, "apps\desktop\dist-installer\win-unpacked\AStrians Nexus.exe")

If Not fso.FileExists(exePath) Then
  MsgBox "Visualizador local nao encontrado em: " & exePath & vbCrLf & "Execute 'npm run dist:win' primeiro.", vbCritical, "AStrians Nexus - Visualizador Local"
  WScript.Quit 1
End If

On Error Resume Next
shell.CurrentDirectory = fso.GetParentFolderName(exePath)
shell.Run """" & exePath & """", 1, False
If Err.Number <> 0 Then
  MsgBox "Nao foi possivel abrir o AStrians Nexus (" & Err.Description & ").", vbCritical, "AStrians Nexus - Visualizador Local"
  WScript.Quit 1
End If
On Error GoTo 0
