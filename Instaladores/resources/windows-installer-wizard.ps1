param(
    [switch]$Uninstall,
    [string]$InstalledPath = ""
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.IO.Compression.FileSystem

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$InstallersRoot = Split-Path -Parent $ScriptDir
$AppName = "AStrians Nexus"
$AppVersion = "0.1.0-mvp"
$Publisher = "AStrians"
$ZipPackage = Join-Path (Join-Path $InstallersRoot "Windows") "AStrians Nexus-0.1.0-mvp-win.zip"
$UnpackedSource = Join-Path (Join-Path $InstallersRoot "Windows") "win-unpacked"
$IconSource = Join-Path $ScriptDir "icon.ico"

# --- Modo Desinstalador Gráfico ---
if ($Uninstall) {
    $res = [System.Windows.MessageBox]::Show(
        "Pretende desinstalar o $AppName ($AppVersion) e remover os atalhos deste computador?",
        "Desinstalar $AppName",
        [System.Windows.MessageBoxButton]::YesNo,
        [System.Windows.MessageBoxImage]::Question
    )
    if ($res -ne [System.Windows.MessageBoxResult]::Yes) { exit 0 }

    $targetDir = if ($InstalledPath) { $InstalledPath } else { Join-Path $env:LOCALAPPDATA "Programs\AStrians Nexus" }
    Get-Process -Name "AStrians Nexus" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 400

    if (Test-Path $targetDir) { Remove-Item -Recurse -Force $targetDir -ErrorAction SilentlyContinue }
    $desktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "$AppName.lnk"
    $startMenuLnk = Join-Path ([Environment]::GetFolderPath("Programs")) "$AppName.lnk"
    if (Test-Path $desktopLnk) { Remove-Item -Force $desktopLnk -ErrorAction SilentlyContinue }
    if (Test-Path $startMenuLnk) { Remove-Item -Force $startMenuLnk -ErrorAction SilentlyContinue }
    Remove-Item -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AStriansNexus" -Force -ErrorAction SilentlyContinue

    [System.Windows.MessageBox]::Show(
        "$AppName foi desinstalado com sucesso.",
        "Desinstalação Concluída",
        [System.Windows.MessageBoxButton]::OK,
        [System.Windows.MessageBoxImage]::Information
    ) | Out-Null
    exit 0
}

# --- Deteção Automática Windows 10 / 11 & Compatibilidade ---
$ntKey = Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion" -ErrorAction SilentlyContinue
$buildNum = [int]($ntKey.CurrentBuildNumber | ForEach-Object { $_ })
$displayVer = if ($ntKey.DisplayVersion) { $ntKey.DisplayVersion } elseif ($ntKey.ReleaseId) { $ntKey.ReleaseId } else { "" }
$winLabel = if ($buildNum -ge 22000) { "Windows 11" } elseif ($buildNum -ge 10240) { "Windows 10" } else { "Windows ($buildNum)" }
$is64 = [Environment]::Is64BitOperatingSystem
$ramGb = [math]::Round(((Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue).TotalPhysicalMemory / 1GB), 1)
$sysDrive = Get-PSDrive -Name ($env:LOCALAPPDATA.Substring(0, 1)) -ErrorAction SilentlyContinue
$freeGb = if ($sysDrive) { [math]::Round(($sysDrive.Free / 1GB), 1) } else { 0 }

$hasPayload = (Test-Path $ZipPackage) -or (Test-Path (Join-Path $UnpackedSource "AStrians Nexus.exe"))
$compatOk = ($buildNum -ge 10240) -and $is64 -and $hasPayload -and ($freeGb -ge 0.4)

$compatSummary = @(
    "Sistema Operativo: $winLabel $displayVer (Build $buildNum)"
    "Arquitetura: $(if ($is64) { '64 bits (x64) — Compatível' } else { '32 bits — Requer 64 bits' })"
    "Memória RAM: $ramGb GB   |   Espaço Livre: $freeGb GB"
    "Pacote de Instalação: $(if (Test-Path $ZipPackage) { 'Pronto (AStrians Nexus-0.1.0-mvp-win.zip)' } elseif (Test-Path $UnpackedSource) { 'Pronto (win-unpacked)' } else { 'Em falta!' })"
) -join "`n"

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Instalador AStrians Nexus ($AppVersion)"
        Width="620" Height="460"
        WindowStartupLocation="CenterScreen"
        ResizeMode="NoResize"
        Background="#131316"
        Foreground="#F4F4F5"
        FontFamily="Segoe UI">
    <Grid Margin="24">
        <Grid.RowDefinitions>
            <RowDefinition Height="Auto"/>
            <RowDefinition Height="*"/>
            <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>

        <!-- Header -->
        <StackPanel Grid.Row="0" Orientation="Horizontal" Margin="0,0,0,18">
            <Border Width="44" Height="44" CornerRadius="10" Background="#EA580C" Margin="0,0,14,0">
                <TextBlock Text="AN" FontSize="18" FontWeight="Bold" Foreground="White"
                           HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <StackPanel VerticalAlignment="Center">
                <TextBlock Text="AStrians Nexus — Assistente de Instalação" FontSize="18" FontWeight="SemiBold" Foreground="#FAFAFA"/>
                <TextBlock Text="Versão $AppVersion  •  Plataforma Desktop Modular (Windows 10 / 11)" FontSize="12" Foreground="#A1A1AA"/>
            </StackPanel>
        </StackPanel>

        <!-- Conteúdo dinâmico -->
        <Border Grid.Row="1" Background="#1C1C21" BorderBrush="#2E2E36" BorderThickness="1" CornerRadius="10" Padding="18">
            <Grid>
                <!-- Passo 1: Compatibilidade -->
                <StackPanel x:Name="Step1Panel" Visibility="Visible">
                    <TextBlock Text="1. Verificação Automática de Compatibilidade" FontSize="15" FontWeight="SemiBold" Margin="0,0,0,10"/>
                    <TextBlock Text="O sistema analisou o seu computador automaticamente:" Foreground="#D4D4D8" FontSize="12" Margin="0,0,0,10"/>
                    <Border Background="#131316" BorderBrush="#2E2E36" BorderThickness="1" CornerRadius="8" Padding="12" Margin="0,0,0,14">
                        <TextBlock x:Name="CompatBox" FontFamily="Consolas" FontSize="12" Foreground="#E4E4E7" TextWrapping="Wrap"/>
                    </Border>
                    <Border x:Name="CompatBadge" Background="#14532D" CornerRadius="6" Padding="10">
                        <TextBlock x:Name="CompatBadgeText" Text="Sistema 100% compatível. Clique em Seguinte para escolher a pasta de instalação."
                                   Foreground="#DCFCE7" FontSize="12" FontWeight="Medium"/>
                    </Border>
                </StackPanel>

                <!-- Passo 2: Pasta & Atalhos -->
                <StackPanel x:Name="Step2Panel" Visibility="Collapsed">
                    <TextBlock Text="2. Destino e Atalhos da Aplicação" FontSize="15" FontWeight="SemiBold" Margin="0,0,0,12"/>
                    <TextBlock Text="Pasta onde o AStrians Nexus será instalado:" Foreground="#D4D4D8" FontSize="12" Margin="0,0,0,6"/>
                    <Grid Margin="0,0,0,16">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="*"/>
                            <ColumnDefinition Width="Auto"/>
                        </Grid.ColumnDefinitions>
                        <TextBox x:Name="InstallPathBox" Grid.Column="0" Height="34" Padding="8,6"
                                 Background="#131316" Foreground="#FAFAFA" BorderBrush="#3F3F46" VerticalContentAlignment="Center"/>
                        <Button x:Name="BrowseBtn" Grid.Column="1" Content="Procurar..." Width="96" Height="34" Margin="8,0,0,0"
                                Background="#27272A" Foreground="#FAFAFA" BorderBrush="#3F3F46"/>
                    </Grid>
                    <CheckBox x:Name="ChkStartMenu" Content="Adicionar ao Menu Iniciar do Windows" IsChecked="True" Foreground="#E4E4E7" Margin="0,0,0,8"/>
                    <CheckBox x:Name="ChkDesktop" Content="Criar atalho no Ambiente de Trabalho" IsChecked="True" Foreground="#E4E4E7" Margin="0,0,0,8"/>
                    <CheckBox x:Name="ChkRegisterApp" Content="Registar em Aplicações Instaladas (Programas e Funcionalidades)" IsChecked="True" Foreground="#E4E4E7"/>
                </StackPanel>

                <!-- Passo 3: Progresso -->
                <StackPanel x:Name="Step3Panel" Visibility="Collapsed" VerticalAlignment="Center">
                    <TextBlock Text="A instalar o AStrians Nexus..." FontSize="16" FontWeight="SemiBold" Margin="0,0,0,10"/>
                    <TextBlock x:Name="ProgressStatus" Text="A preparar ficheiros..." Foreground="#A1A1AA" FontSize="12" Margin="0,0,0,12"/>
                    <ProgressBar x:Name="InstallProgress" Height="16" Minimum="0" Maximum="100" Value="10" Foreground="#EA580C" Background="#27272A"/>
                </StackPanel>

                <!-- Passo 4: Concluído -->
                <StackPanel x:Name="Step4Panel" Visibility="Collapsed" VerticalAlignment="Center">
                    <TextBlock Text="Instalação Concluída!" FontSize="18" FontWeight="SemiBold" Foreground="#4ADE80" Margin="0,0,0,10"/>
                    <TextBlock x:Name="FinalMsg" TextWrapping="Wrap" Foreground="#E4E4E7" FontSize="13" Margin="0,0,0,16"/>
                    <CheckBox x:Name="ChkLaunchNow" Content="Abrir o AStrians Nexus ao concluir" IsChecked="True" Foreground="#FAFAFA" FontSize="13"/>
                </StackPanel>
            </Grid>
        </Border>

        <!-- Rodapé / Botões -->
        <Grid Grid.Row="2" Margin="0,16,0,0">
            <Grid.ColumnDefinitions>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <Button x:Name="CancelBtn" Grid.Column="1" Content="Cancelar" Width="100" Height="34" Margin="0,0,10,0"
                    Background="#27272A" Foreground="#E4E4E7" BorderBrush="#3F3F46"/>
            <Button x:Name="NextBtn" Grid.Column="2" Content="Seguinte >" Width="130" Height="34"
                    Background="#EA580C" Foreground="White" FontWeight="SemiBold" BorderThickness="0"/>
        </Grid>
    </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$Step1 = $window.FindName("Step1Panel")
$Step2 = $window.FindName("Step2Panel")
$Step3 = $window.FindName("Step3Panel")
$Step4 = $window.FindName("Step4Panel")
$CompatBox = $window.FindName("CompatBox")
$CompatBadge = $window.FindName("CompatBadge")
$CompatBadgeText = $window.FindName("CompatBadgeText")
$InstallPathBox = $window.FindName("InstallPathBox")
$BrowseBtn = $window.FindName("BrowseBtn")
$ChkStartMenu = $window.FindName("ChkStartMenu")
$ChkDesktop = $window.FindName("ChkDesktop")
$ChkRegisterApp = $window.FindName("ChkRegisterApp")
$ProgressStatus = $window.FindName("ProgressStatus")
$InstallProgress = $window.FindName("InstallProgress")
$FinalMsg = $window.FindName("FinalMsg")
$ChkLaunchNow = $window.FindName("ChkLaunchNow")
$CancelBtn = $window.FindName("CancelBtn")
$NextBtn = $window.FindName("NextBtn")

$CompatBox.Text = $compatSummary
$InstallPathBox.Text = Join-Path $env:LOCALAPPDATA "Programs\AStrians Nexus"

if (-not $compatOk) {
    $CompatBadge.Background = "#7F1D1D"
    $CompatBadgeText.Foreground = "#FEE2E2"
    $CompatBadgeText.Text = "Incompatibilidade ou pacote em falta. Verifique se está em Windows 10/11 64 bits com a pasta Windows intacta."
    $NextBtn.IsEnabled = $false
}

$script:currentStep = 1

function Pump-UI {
    [System.Windows.Forms.Application]::DoEvents()
}

function Create-Shortcut([string]$lnkPath, [string]$targetExe, [string]$workDir, [string]$iconFile) {
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($lnkPath)
    $sc.TargetPath = $targetExe
    $sc.WorkingDirectory = $workDir
    if (Test-Path $iconFile) { $sc.IconLocation = "$iconFile,0" }
    $sc.Description = "$AppName — Plataforma Desktop Modular"
    $sc.Save()
}

$BrowseBtn.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.SelectedPath = $InstallPathBox.Text
    $dlg.Description = "Escolha a pasta de instalação do AStrians Nexus"
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $chosen = $dlg.SelectedPath
        if ((Split-Path -Leaf $chosen) -ne $AppName) {
            $chosen = Join-Path $chosen $AppName
        }
        $InstallPathBox.Text = $chosen
    }
})

$CancelBtn.Add_Click({
    $window.Close()
})

$NextBtn.Add_Click({
    if ($script:currentStep -eq 1) {
        $Step1.Visibility = "Collapsed"
        $Step2.Visibility = "Visible"
        $NextBtn.Content = "Instalar"
        $script:currentStep = 2
        return
    }

    if ($script:currentStep -eq 2) {
        $targetDir = $InstallPathBox.Text.Trim()
        if (-not $targetDir) { return }

        $Step2.Visibility = "Collapsed"
        $Step3.Visibility = "Visible"
        $NextBtn.IsEnabled = $false
        $CancelBtn.IsEnabled = $false
        $script:currentStep = 3
        Pump-UI

        try {
            $ProgressStatus.Text = "A encerrar instâncias anteriores..."
            $InstallProgress.Value = 15
            Pump-UI
            Get-Process -Name "AStrians Nexus" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 300

            $ProgressStatus.Text = "A preparar diretório de destino..."
            $InstallProgress.Value = 25
            Pump-UI
            if (Test-Path $targetDir) {
                Remove-Item -Recurse -Force $targetDir
            }
            New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

            $ProgressStatus.Text = "A extrair ficheiros da aplicação (Windows 64 bits)..."
            $InstallProgress.Value = 50
            Pump-UI
            if (Test-Path $ZipPackage) {
                [System.IO.Compression.ZipFile]::ExtractToDirectory($ZipPackage, $targetDir)
            } else {
                Copy-Item -Path (Join-Path $UnpackedSource "*") -Destination $targetDir -Recurse -Force
            }

            $exePath = Join-Path $targetDir "AStrians Nexus.exe"
            $installedIcon = Join-Path $targetDir "icon.ico"
            if (Test-Path $IconSource) { Copy-Item -Force $IconSource $installedIcon }

            $ProgressStatus.Text = "A criar atalhos e desinstalador..."
            $InstallProgress.Value = 80
            Pump-UI

            if ($ChkStartMenu.IsChecked) {
                $startLnk = Join-Path ([Environment]::GetFolderPath("Programs")) "$AppName.lnk"
                Create-Shortcut $startLnk $exePath $targetDir $installedIcon
            }
            if ($ChkDesktop.IsChecked) {
                $deskLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "$AppName.lnk"
                Create-Shortcut $deskLnk $exePath $targetDir $installedIcon
            }

            # Copia o próprio script de desinstalação gráfica
            $uninstallPs = Join-Path $targetDir "uninstall-wizard.ps1"
            Copy-Item -Force $PSCommandPath $uninstallPs
            $uninstallVbs = Join-Path $targetDir "Desinstalar AStrians Nexus.vbs"
            @"
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File ""$uninstallPs"" -Uninstall -InstalledPath ""$targetDir""", 0, False
"@ | Set-Content -Encoding ASCII $uninstallVbs

            if ($ChkRegisterApp.IsChecked) {
                $regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AStriansNexus"
                New-Item -Path $regPath -Force | Out-Null
                Set-ItemProperty -Path $regPath -Name "DisplayName" -Value $AppName
                Set-ItemProperty -Path $regPath -Name "DisplayVersion" -Value $AppVersion
                Set-ItemProperty -Path $regPath -Name "Publisher" -Value $Publisher
                Set-ItemProperty -Path $regPath -Name "InstallLocation" -Value $targetDir
                Set-ItemProperty -Path $regPath -Name "DisplayIcon" -Value "$installedIcon"
                Set-ItemProperty -Path $regPath -Name "UninstallString" -Value "wscript.exe `"$uninstallVbs`""
                Set-ItemProperty -Path $regPath -Name "NoModify" -Type DWord -Value 1
                Set-ItemProperty -Path $regPath -Name "NoRepair" -Type DWord -Value 1
            }

            $InstallProgress.Value = 100
            $ProgressStatus.Text = "Concluído!"
            Pump-UI

            $Step3.Visibility = "Collapsed"
            $Step4.Visibility = "Visible"
            $FinalMsg.Text = "O $AppName foi instalado em:`n$targetDir`n`nFicou disponível no Menu Iniciar e nas Aplicações Instaladas do Windows."
            $NextBtn.Content = "Concluir"
            $NextBtn.IsEnabled = $true
            $script:currentStep = 4
        } catch {
            [System.Windows.MessageBox]::Show(
                "Erro durante a instalação: $($_.Exception.Message)",
                "Erro de Instalação",
                [System.Windows.MessageBoxButton]::OK,
                [System.Windows.MessageBoxImage]::Error
            ) | Out-Null
            $window.Close()
        }
        return
    }

    if ($script:currentStep -eq 4) {
        if ($ChkLaunchNow.IsChecked) {
            $exePath = Join-Path ($InstallPathBox.Text.Trim()) "AStrians Nexus.exe"
            if (Test-Path $exePath) { Start-Process -FilePath $exePath -WorkingDirectory ($InstallPathBox.Text.Trim()) }
        }
        $window.Close()
    }
})

[void]$window.ShowDialog()
