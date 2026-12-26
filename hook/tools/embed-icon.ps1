<#
.SYNOPSIS
  Embeds assets/dfn.ico as the default icon (RT_GROUP_ICON + RT_ICON) of a built dfn.exe.
.DESCRIPTION
  Uses the Win32 resource update APIs so no rc.exe / windres is required.
  Run after `cargo build --release`:
    powershell -NoProfile -ExecutionPolicy Bypass -File tools/embed-icon.ps1 dist/dfn.exe assets/dfn.ico
#>
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$Ico
)
$ErrorActionPreference = 'Stop'

$exePath = (Resolve-Path -LiteralPath $Exe).Path
$icoPath = (Resolve-Path -LiteralPath $Ico).Path
$icoBytes = [IO.File]::ReadAllBytes($icoPath)
if ($icoBytes.Length -lt 6) { throw "ICO file is too small: $icoPath" }
$count = [BitConverter]::ToUInt16($icoBytes, 4)
if ($count -lt 1 -or $icoBytes.Length -lt (6 + 16 * $count)) { throw "Invalid ICO header: $icoPath" }

$frames = @()
$group = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($group)
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$count)
for ($i = 0; $i -lt $count; $i++) {
  $o = 6 + 16 * $i
  $w = $icoBytes[$o]
  $h = $icoBytes[$o + 1]
  $bytes = [BitConverter]::ToUInt32($icoBytes, $o + 8)
  $offset = [BitConverter]::ToUInt32($icoBytes, $o + 12)
  if (($offset + $bytes) -gt $icoBytes.Length) { throw "Truncated ICO frame $i" }
  $data = New-Object byte[] $bytes
  [Array]::Copy($icoBytes, [int]$offset, $data, 0, [int]$bytes)
  $id = $i + 1
  $frames += @{ Id = $id; Data = $data }
  $bw.Write([byte]$w)
  $bw.Write([byte]$h)
  $bw.Write([byte]0)                      # color count
  $bw.Write([byte]0)                      # reserved
  $bw.Write([uint16]1)                    # planes
  $bw.Write([uint16]32)                   # bit count
  $bw.Write([uint32]$bytes)               # bytes in resource
  $bw.Write([uint16]$id)                  # icon resource id
}
$bw.Flush()
$groupBytes = $group.ToArray()
$bw.Dispose()
$group.Dispose()

if (-not ('DfnResourceUpdate' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DfnResourceUpdate {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern IntPtr BeginUpdateResource(string fileName, bool deleteExistingResources);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool UpdateResource(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool EndUpdateResource(IntPtr hUpdate, bool discard);
}
'@
}

$lang = [uint16]0x0409
$h = [DfnResourceUpdate]::BeginUpdateResource($exePath, $false)
if ($h -eq [IntPtr]::Zero) {
  throw "BeginUpdateResource failed (Win32 error $([Runtime.InteropServices.Marshal]::GetLastWin32Error())): $exePath"
}
$discard = $true
try {
  foreach ($f in $frames) {
    $ok = [DfnResourceUpdate]::UpdateResource($h, [IntPtr]3, [IntPtr]$f.Id, $lang, $f.Data, [uint32]$f.Data.Length)
    if (-not $ok) { throw "UpdateResource(RT_ICON $($f.Id)) failed (Win32 error $([Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
  }
  $ok = [DfnResourceUpdate]::UpdateResource($h, [IntPtr]14, [IntPtr]1, $lang, $groupBytes, [uint32]$groupBytes.Length)
  if (-not $ok) { throw "UpdateResource(RT_GROUP_ICON) failed (Win32 error $([Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
  $discard = $false
} finally {
  $ok = [DfnResourceUpdate]::EndUpdateResource($h, $discard)
  if (-not $ok -and -not $discard) {
    throw "EndUpdateResource failed (Win32 error $([Runtime.InteropServices.Marshal]::GetLastWin32Error()))"
  }
}
Write-Host "[icon] Embedded $count icon frame(s) into $exePath"
