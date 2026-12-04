param(
  [Parameter(Mandatory = $true)][string]$InputFile,
  [Parameter(Mandatory = $true)][string]$OutputFile
)

Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OrgShellIcon {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SHFILEINFO {
    public IntPtr hIcon;
    public int iIcon;
    public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szDisplayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string szTypeName;
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes, ref SHFILEINFO psfi, uint cbFileInfo, uint uFlags);
  [DllImport("user32.dll")]
  public static extern bool DestroyIcon(IntPtr hIcon);
}
'@

$paths = @()
try {
  $raw = [System.IO.File]::ReadAllText($InputFile, [System.Text.Encoding]::UTF8)
  $parsed = $raw | ConvertFrom-Json
  if ($parsed) { $paths = @($parsed) }
} catch {
  $paths = @()
}

$result = @{}
foreach ($p in $paths) {
  if ([string]::IsNullOrEmpty($p)) { continue }
  $info = New-Object OrgShellIcon+SHFILEINFO
  $size = [System.Runtime.InteropServices.Marshal]::SizeOf($info)
  # SHGFI_ICON (0x100) | SHGFI_LARGEICON (0x0)
  [void][OrgShellIcon]::SHGetFileInfo($p, 0, [ref]$info, $size, 0x100)
  if ($info.hIcon -ne [IntPtr]::Zero) {
    try {
      $bitmap = [System.Drawing.Icon]::FromHandle($info.hIcon).ToBitmap()
      $stream = New-Object System.IO.MemoryStream
      $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
      $result[$p] = [Convert]::ToBase64String($stream.ToArray())
      $stream.Dispose()
      $bitmap.Dispose()
    } catch {
    } finally {
      [void][OrgShellIcon]::DestroyIcon($info.hIcon)
    }
  }
}

$json = $result | ConvertTo-Json -Compress -Depth 4
if (-not $json) { $json = '{}' }
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($OutputFile, $json, $utf8)
