<#
.SYNOPSIS
  Installs DFN - Discord Animated Emoji (Free) for the Discord desktop app (Windows x64).

.DESCRIPTION
  One-line install:
    irm https://dfn.sgdev.is-a.bot/install.ps1 | iex

  Downloads the latest portable exe and SHA256SUMS.txt from GitHub Releases,
  verifies the checksum, installs to %LOCALAPPDATA%\Programs\DFN, creates Start
  Menu and Desktop shortcuts, and launches DFN.

.PARAMETER Version
  Release to install: "latest" (default) or a tag such as "v0.2.0".

.PARAMETER InstallDir
  Override the install folder (advanced / testing).

.PARAMETER NoLaunch
  Install but do not start DFN.

.PARAMETER NoShortcuts
  Do not create Start Menu or Desktop shortcuts.

.PARAMETER Uninstall
  Stop DFN, restore Discord, and remove files and shortcuts.

.PARAMETER NoRestore
  With -Uninstall: skip running "dfn.exe --restore".
#>
param(
  [string]$Version = 'latest',
  [string]$InstallDir = '',
  [switch]$NoLaunch,
  [switch]$NoShortcuts,
  [switch]$Uninstall,
  [switch]$NoRestore
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$script:Repo = 'sgdev-official/discord-free-nitro-animated-emoji'
$script:Site = 'https://dfn.sgdev.is-a.bot'
$script:AssetName = 'dfn-windows-x64.exe'
$script:InstalledName = 'dfn.exe'
$script:ShortcutName = 'DFN.lnk'
$script:StartFolderName = 'DFN'
$script:LegacyInstallRoot = Join-Path $env:LOCALAPPDATA 'Programs\FreeNitroEmoji'

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
  $script:InstallRoot = Join-Path $env:LOCALAPPDATA 'Programs\DFN'
} else {
  $script:InstallRoot = [IO.Path]::GetFullPath($InstallDir)
}
$script:InstalledExe = Join-Path $script:InstallRoot $script:InstalledName

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch { }

function Get-StartMenuDir {
  return (Join-Path $env:APPDATA ("Microsoft\Windows\Start Menu\Programs\" + $script:StartFolderName))
}

function Get-LegacyStartMenuDir {
  return (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Free Nitro Emoji')
}

function Get-DesktopDir {
  $d = [Environment]::GetFolderPath('Desktop')
  if ([string]::IsNullOrWhiteSpace($d)) { $d = Join-Path $env:USERPROFILE 'Desktop' }
  return $d
}

function Get-RunningDfn {
  $found = @()
  $all = @(Get-Process -Name 'dfn', 'free-nitro-hook' -ErrorAction SilentlyContinue)
  foreach ($proc in $all) {
    $path = $null
    try { $path = $proc.Path } catch { }
    if ($path -and $path.StartsWith($script:InstallRoot, [StringComparison]::OrdinalIgnoreCase)) {
      $found += $proc
      continue
    }
    if ($path -and $script:LegacyInstallRoot -and $path.StartsWith($script:LegacyInstallRoot, [StringComparison]::OrdinalIgnoreCase)) {
      $found += $proc
    }
  }
  return $found
}

function Save-Url {
  param([string]$Url, [string]$OutFile)
  $lastError = $null
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    try {
      Invoke-WebRequest -Uri $Url -OutFile $OutFile -UseBasicParsing -TimeoutSec 90
      return
    } catch {
      $lastError = $_
      Start-Sleep -Milliseconds 900
    }
  }
  throw "Download failed: $Url ($($lastError.Exception.Message))"
}

function New-ShortcutFile {
  param(
    [string]$LnkPath,
    [string]$TargetPath,
    [string]$Arguments = '',
    [string]$Description = '',
    [string]$IconPath = ''
  )
  $shell = New-Object -ComObject WScript.Shell
  $sc = $shell.CreateShortcut($LnkPath)
  $sc.TargetPath = $TargetPath
  if ($Arguments) { $sc.Arguments = $Arguments }
  $sc.WorkingDirectory = $script:InstallRoot
  if ($Description) { $sc.Description = $Description }
  if ($IconPath) { $sc.IconLocation = "$IconPath,0" }
  $sc.Save()
}

function Remove-Shortcuts {
  $paths = @(
    (Join-Path (Get-StartMenuDir) $script:ShortcutName),
    (Join-Path (Get-StartMenuDir) 'Uninstall DFN.lnk'),
    (Join-Path (Get-DesktopDir) $script:ShortcutName)
  )
  foreach ($p in $paths) {
    if (Test-Path -LiteralPath $p) {
      try { Remove-Item -LiteralPath $p -Force -ErrorAction Stop } catch { }
    }
  }
  $dir = Get-StartMenuDir
  if (Test-Path -LiteralPath $dir) {
    try {
      if (@(Get-ChildItem -LiteralPath $dir -Force).Count -eq 0) {
        Remove-Item -LiteralPath $dir -Force -ErrorAction Stop
      }
    } catch { }
  }
}

function Remove-LegacyShortcuts {
  $legacyDesktop = Join-Path (Get-DesktopDir) 'Free Nitro Emoji Hook.lnk'
  if (Test-Path -LiteralPath $legacyDesktop) {
    try { Remove-Item -LiteralPath $legacyDesktop -Force -ErrorAction Stop } catch { }
  }
  $legacyDir = Get-LegacyStartMenuDir
  if (Test-Path -LiteralPath $legacyDir) {
    try { Remove-Item -LiteralPath $legacyDir -Recurse -Force -ErrorAction Stop } catch { }
  }
}

function Remove-DirectoryWithRetry {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { return $true }
  for ($i = 0; $i -lt 12 -and (Test-Path -LiteralPath $Path); $i++) {
    try { Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 400 }
  }
  return (-not (Test-Path -LiteralPath $Path))
}

function Uninstall-Dfn {
  Write-Host ''
  Write-Host 'DFN - uninstall' -ForegroundColor Cyan
  Write-Host "  Install folder : $($script:InstallRoot)"

  $procs = @(Get-RunningDfn)
  foreach ($proc in $procs) {
    Write-Host "[dfn] Stopping running DFN (PID $($proc.Id))..."
    try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
  }
  if ($procs.Count -gt 0) { Start-Sleep -Milliseconds 700 }

  if (-not $NoRestore -and (Test-Path -LiteralPath $script:InstalledExe)) {
    Write-Host '[dfn] Restarting Discord normally so the debug port closes...'
    try {
      & $script:InstalledExe --restore | Out-Null
    } catch {
      Write-Host "[dfn] Could not run --restore automatically: $($_.Exception.Message)" -ForegroundColor Yellow
      Write-Host '[dfn] Quit Discord and start it again to close the debug port.' -ForegroundColor Yellow
    }
  }

  Remove-Shortcuts
  Remove-LegacyShortcuts
  if (-not (Remove-DirectoryWithRetry $script:InstallRoot)) {
    throw "Could not remove $($script:InstallRoot). Close any running dfn.exe window and try again."
  }
  if ($script:LegacyInstallRoot -and ($script:LegacyInstallRoot -ne $script:InstallRoot) -and (Test-Path -LiteralPath $script:LegacyInstallRoot)) {
    [void](Remove-DirectoryWithRetry $script:LegacyInstallRoot)
  }
  Write-Host '[ok] DFN has been removed.' -ForegroundColor Green
}

function Install-Dfn {
  if (-not [Environment]::Is64BitOperatingSystem) {
    throw 'DFN needs 64-bit Windows (Windows 10 or 11 x64).'
  }

  $ver = $Version.Trim()
  if ([string]::IsNullOrWhiteSpace($ver) -or $ver -eq 'latest') {
    $base = "https://github.com/$($script:Repo)/releases/latest/download"
    $label = 'latest release'
  } else {
    if (-not $ver.StartsWith('v')) { $ver = "v$ver" }
    $base = "https://github.com/$($script:Repo)/releases/download/$ver"
    $label = $ver
  }

  Write-Host ''
  Write-Host 'DFN - Discord Animated Emoji (Free) - installer' -ForegroundColor Cyan
  Write-Host "  Release        : $label"
  Write-Host "  Install folder : $($script:InstallRoot)"
  Write-Host ''

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('dfn-install-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp -Force | Out-Null
  try {
    $sumFile = Join-Path $tmp 'SHA256SUMS.txt'
    $exeFile = Join-Path $tmp $script:AssetName

    Write-Host '[1/4] Downloading checksum...'
    Save-Url "$base/SHA256SUMS.txt" $sumFile
    Write-Host '[2/4] Downloading portable exe...'
    Save-Url "$base/$($script:AssetName)" $exeFile

    $sumText = [IO.File]::ReadAllText($sumFile)
    $expected = $null
    foreach ($line in ($sumText -split "`r?`n")) {
      if ($line -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') {
        $hash = $Matches[1].ToLowerInvariant()
        $name = $Matches[2]
        if ($name -eq $script:AssetName -or $name -eq $script:InstalledName) { $expected = $hash; break }
        if (-not $expected) { $expected = $hash }
      }
    }
    if (-not $expected) { throw 'Could not find a SHA-256 checksum in SHA256SUMS.txt.' }

    $actual = (Get-FileHash -LiteralPath $exeFile -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $expected) {
      throw "Checksum mismatch: expected $expected but downloaded file was $actual. The download was discarded."
    }
    Write-Host "[ok]  SHA-256 verified: $actual" -ForegroundColor Green

    $procs = @(Get-RunningDfn)
    if ($procs.Count -gt 0) {
      Write-Host '[3/4] Stopping the running DFN so the exe can be replaced...'
      foreach ($proc in $procs) {
        try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
      }
      Start-Sleep -Milliseconds 800
    } else {
      Write-Host '[3/4] Installing files...'
    }
    New-Item -ItemType Directory -Path $script:InstallRoot -Force | Out-Null
    try {
      Copy-Item -LiteralPath $exeFile -Destination $script:InstalledExe -Force -ErrorAction Stop
    } catch {
      throw "Could not copy the exe to $($script:InstalledExe). Close any running dfn.exe window and try again. ($($_.Exception.Message))"
    }
    Write-Host "[ok]  Installed exe: $($script:InstalledExe)" -ForegroundColor Green

    if (-not $NoShortcuts) {
      Write-Host '[4/4] Creating shortcuts...'
      $startDir = Get-StartMenuDir
      New-Item -ItemType Directory -Path $startDir -Force | Out-Null
      New-ShortcutFile -LnkPath (Join-Path $startDir $script:ShortcutName) -TargetPath $script:InstalledExe -Description 'Launch DFN - Discord Animated Emoji (Free). Keep its window open; Ctrl+C restores Discord.' -IconPath $script:InstalledExe
      # Surge serves .ps1 files as application/octet-stream, so PowerShell's
      # .Content is a byte[]; decode it before building the scriptblock.
      $uninstallArgs = '-NoProfile -ExecutionPolicy Bypass -Command "$r = Invoke-WebRequest -UseBasicParsing ''https://dfn.sgdev.is-a.bot/install.ps1''; $src = if ($r.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($r.Content) } else { [string]$r.Content }; & ([scriptblock]::Create($src)) -Uninstall"'
      New-ShortcutFile -LnkPath (Join-Path $startDir 'Uninstall DFN.lnk') -TargetPath 'powershell.exe' -Arguments $uninstallArgs -Description 'Uninstall DFN' -IconPath $script:InstalledExe
      $desktop = Get-DesktopDir
      if (Test-Path -LiteralPath $desktop) {
        New-ShortcutFile -LnkPath (Join-Path $desktop $script:ShortcutName) -TargetPath $script:InstalledExe -Description 'Launch DFN - Discord Animated Emoji (Free)' -IconPath $script:InstalledExe
      }
      Write-Host '[ok]  Start Menu and Desktop shortcuts created.' -ForegroundColor Green
      # Clean up shortcuts left by the old Free Nitro Emoji installer.
      Remove-LegacyShortcuts
    } else {
      Write-Host '[4/4] Skipping shortcuts (-NoShortcuts).'
    }

    # Remove files left by the old installer name, if present and unused.
    if ($script:LegacyInstallRoot -and ($script:LegacyInstallRoot -ne $script:InstallRoot) -and (Test-Path -LiteralPath $script:LegacyInstallRoot)) {
      [void](Remove-DirectoryWithRetry $script:LegacyInstallRoot)
    }

    $others = @(Get-Process -Name 'dfn' -ErrorAction SilentlyContinue)
    if ($others.Count -gt 0) {
      Write-Host '[dfn] Note: another DFN copy is running from a different folder. Close it if you see two buttons.' -ForegroundColor Yellow
    }

    if ($NoLaunch) {
      Write-Host ''
      Write-Host "[ok] Installed $label to $($script:InstalledExe) (not started: -NoLaunch)." -ForegroundColor Green
    } else {
      Write-Host ''
      Write-Host '[dfn] Starting DFN...' -ForegroundColor Cyan
      Write-Host '      Discord will restart so DFN can attach.' -ForegroundColor Yellow
      Write-Host '      Send any unsent Discord draft first next time.'
      Write-Host '      Keep the DFN window open (minimise it). Press Ctrl+C when done to restore Discord and close the debug port.'
      Start-Process -FilePath $script:InstalledExe -WorkingDirectory $script:InstallRoot | Out-Null
      Write-Host ''
      Write-Host "[ok] Installed and launched $label." -ForegroundColor Green
      Write-Host '     Look for the happy-face button beside GIF / Sticker / Emoji / Apps in Discord.'
    }
  } finally {
    if (Test-Path -LiteralPath $tmp) {
      Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}

try {
  if ($Uninstall) {
    Uninstall-Dfn
  } else {
    Install-Dfn
  }
} catch {
  Write-Host ''
  Write-Host "[x] $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '    Nothing else was changed. If a DFN window was running, close it or run install.ps1 again.'
}
