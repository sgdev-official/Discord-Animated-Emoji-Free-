<#
.SYNOPSIS
  Installs the Free Nitro Emoji hook for the Discord desktop app (Windows x64).

.DESCRIPTION
  One-line install:
    irm https://dfn.sgdev.is-a.bot/install.ps1 | iex

  Downloads the latest portable exe and SHA256SUMS.txt from GitHub Releases,
  verifies the checksum, installs to %LOCALAPPDATA%\Programs\FreeNitroEmoji,
  creates Start Menu and Desktop shortcuts, and launches the hook.

.PARAMETER Version
  Release to install: "latest" (default) or a tag such as "v0.1.3".

.PARAMETER InstallDir
  Override the install folder (advanced / testing).

.PARAMETER NoLaunch
  Install but do not start the hook.

.PARAMETER NoShortcuts
  Do not create Start Menu or Desktop shortcuts.

.PARAMETER Uninstall
  Stop the installed hook, restore Discord, and remove files and shortcuts.

.PARAMETER NoRestore
  With -Uninstall: skip running "free-nitro-hook.exe --restore".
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

$script:Repo = 'sgdev-official/discord-free-nitro-anemated-emoji'
$script:Site = 'https://dfn.sgdev.is-a.bot'
$script:AssetName = 'free-nitro-hook-windows-x64.exe'
$script:InstalledName = 'free-nitro-hook.exe'
$script:ShortcutName = 'Free Nitro Emoji Hook.lnk'
$script:StartFolderName = 'Free Nitro Emoji'

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
  $script:InstallRoot = Join-Path $env:LOCALAPPDATA 'Programs\FreeNitroEmoji'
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

function Get-DesktopDir {
  $d = [Environment]::GetFolderPath('Desktop')
  if ([string]::IsNullOrWhiteSpace($d)) { $d = Join-Path $env:USERPROFILE 'Desktop' }
  return $d
}

function Get-RunningHook {
  $found = @()
  $all = @(Get-Process -Name 'free-nitro-hook' -ErrorAction SilentlyContinue)
  foreach ($proc in $all) {
    $path = $null
    try { $path = $proc.Path } catch { }
    if ($path -and $path.StartsWith($script:InstallRoot, [StringComparison]::OrdinalIgnoreCase)) {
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
    (Join-Path (Get-StartMenuDir) 'Uninstall Free Nitro Emoji Hook.lnk'),
    (Join-Path (Get-DesktopDir) $script:ShortcutName)
  )
  foreach ($p in $paths) {
    if (Test-Path -LiteralPath $p) {
      try { Remove-Item -LiteralPath $p -Force -ErrorAction Stop } catch { }
    }
  }
  $startDir = Get-StartMenuDir
  if (Test-Path -LiteralPath $startDir) {
    try {
      if (@(Get-ChildItem -LiteralPath $startDir -Force).Count -eq 0) {
        Remove-Item -LiteralPath $startDir -Force -ErrorAction Stop
      }
    } catch { }
  }
}

function Uninstall-Hook {
  Write-Host ''
  Write-Host 'Free Nitro Emoji Hook - uninstall' -ForegroundColor Cyan
  Write-Host "  Install folder : $($script:InstallRoot)"

  $procs = @(Get-RunningHook)
  foreach ($proc in $procs) {
    Write-Host "[hook] Stopping running hook (PID $($proc.Id))..."
    try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
  }
  if ($procs.Count -gt 0) { Start-Sleep -Milliseconds 700 }

  if (-not $NoRestore -and (Test-Path -LiteralPath $script:InstalledExe)) {
    Write-Host '[hook] Restarting Discord normally so the debug port closes...'
    try {
      & $script:InstalledExe --restore | Out-Null
    } catch {
      Write-Host "[hook] Could not run --restore automatically: $($_.Exception.Message)" -ForegroundColor Yellow
      Write-Host '[hook] Quit Discord and start it again to close the debug port.' -ForegroundColor Yellow
    }
  }

  Remove-Shortcuts
  if (Test-Path -LiteralPath $script:InstallRoot) {
    for ($i = 0; $i -lt 12 -and (Test-Path -LiteralPath $script:InstallRoot); $i++) {
      try { Remove-Item -LiteralPath $script:InstallRoot -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 400 }
    }
  }
  if (Test-Path -LiteralPath $script:InstallRoot) {
    throw "Could not remove $($script:InstallRoot). Close any running free-nitro-hook window and try again."
  }
  Write-Host '[ok] Free Nitro Emoji Hook has been removed.' -ForegroundColor Green
}

function Install-Hook {
  if (-not [Environment]::Is64BitOperatingSystem) {
    throw 'Free Nitro Emoji Hook needs 64-bit Windows (Windows 10 or 11 x64).'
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
  Write-Host 'Free Nitro Emoji Hook - installer' -ForegroundColor Cyan
  Write-Host "  Release        : $label"
  Write-Host "  Install folder : $($script:InstallRoot)"
  Write-Host ''

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('free-nitro-install-' + [Guid]::NewGuid().ToString('N'))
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

    $procs = @(Get-RunningHook)
    if ($procs.Count -gt 0) {
      Write-Host '[3/4] Stopping the installed hook so the exe can be replaced...'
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
      throw "Could not copy the exe to $($script:InstalledExe). Close any running free-nitro-hook window and try again. ($($_.Exception.Message))"
    }
    Write-Host "[ok]  Installed exe: $($script:InstalledExe)" -ForegroundColor Green

    if (-not $NoShortcuts) {
      Write-Host '[4/4] Creating shortcuts...'
      $startDir = Get-StartMenuDir
      New-Item -ItemType Directory -Path $startDir -Force | Out-Null
      New-ShortcutFile -LnkPath (Join-Path $startDir $script:ShortcutName) -TargetPath $script:InstalledExe -Description 'Launch Free Nitro Emoji Hook (keep its window open; Ctrl+C restores Discord)' -IconPath $script:InstalledExe
      # Surge serves .ps1 files as application/octet-stream, so PowerShell's
      # .Content is a byte[]; decode it before building the scriptblock.
      $uninstallArgs = '-NoProfile -ExecutionPolicy Bypass -Command "$r = Invoke-WebRequest -UseBasicParsing ''https://dfn.sgdev.is-a.bot/install.ps1''; $src = if ($r.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($r.Content) } else { [string]$r.Content }; & ([scriptblock]::Create($src)) -Uninstall"'
      New-ShortcutFile -LnkPath (Join-Path $startDir 'Uninstall Free Nitro Emoji Hook.lnk') -TargetPath 'powershell.exe' -Arguments $uninstallArgs -Description 'Uninstall Free Nitro Emoji Hook' -IconPath $script:InstalledExe
      $desktop = Get-DesktopDir
      if (Test-Path -LiteralPath $desktop) {
        New-ShortcutFile -LnkPath (Join-Path $desktop $script:ShortcutName) -TargetPath $script:InstalledExe -Description 'Launch Free Nitro Emoji Hook' -IconPath $script:InstalledExe
      }
      Write-Host '[ok]  Start Menu and Desktop shortcuts created.' -ForegroundColor Green
    } else {
      Write-Host '[4/4] Skipping shortcuts (-NoShortcuts).'
    }

    $others = @(Get-Process -Name 'free-nitro-hook' -ErrorAction SilentlyContinue)
    if ($others.Count -gt 0) {
      Write-Host '[hook] Note: another free-nitro-hook copy is running from a different folder. Close it if you see two buttons.' -ForegroundColor Yellow
    }

    if ($NoLaunch) {
      Write-Host ''
      Write-Host "[ok] Installed $label to $($script:InstalledExe) (not started: -NoLaunch)." -ForegroundColor Green
    } else {
      Write-Host ''
      Write-Host '[hook] Starting Free Nitro Emoji Hook...' -ForegroundColor Cyan
      Write-Host '       Discord will restart so the hook can attach.' -ForegroundColor Yellow
      Write-Host '       Send any unsent Discord draft first next time.'
      Write-Host '       Keep the hook window open. Press Ctrl+C in it when you are done to restore Discord and close the debug port.'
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
    Uninstall-Hook
  } else {
    Install-Hook
  }
} catch {
  Write-Host ''
  Write-Host "[x] $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '    Nothing else was changed. If a hook window was running, close it or run install.ps1 again.'
}
