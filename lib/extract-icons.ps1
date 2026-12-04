param(
  [Parameter(Mandatory = $true)][string]$InputFile,
  [Parameter(Mandatory = $true)][string]$OutputFile
)

Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("46EB5926-582E-4017-9FDF-E8998DAA0950"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IImageList {
  [PreserveSig] int Add(IntPtr hbmImage, IntPtr hbmMask, ref int pi);
  [PreserveSig] int ReplaceIcon(int i, IntPtr hicon, ref int pi);
  [PreserveSig] int SetOverlayImage(int iImage, int iOverlay);
  [PreserveSig] int Replace(int i, IntPtr hbmImage, IntPtr hbmMask);
  [PreserveSig] int AddMasked(IntPtr hbmImage, int crMask, ref int pi);
  [PreserveSig] int Draw(IntPtr pimldp);
  [PreserveSig] int Remove(int i);
  [PreserveSig] int GetIcon(int i, int flags, out IntPtr picon);
}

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

  [DllImport("shell32.dll")]
  public static extern int SHGetImageList(int iImageList, ref Guid riid, out IImageList ppv);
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

function Get-JumboIcon([string]$path) {
  $info = New-Object OrgShellIcon+SHFILEINFO
  $size = [System.Runtime.InteropServices.Marshal]::SizeOf($info)
  # SHGFI_SYSICONINDEX = 0x4000
  [void][OrgShellIcon]::SHGetFileInfo($path, 0, [ref]$info, $size, 0x4000)
  if ($info.iIcon -lt 0) { return [IntPtr]::Zero }

  try {
    $list = $null
    $iid = [Guid]"46EB5926-582E-4017-9FDF-E8998DAA0950"
    $hr = [OrgShellIcon]::SHGetImageList(4, [ref]$iid, [ref]$list)  # SHIL_JUMBO
    if ($hr -eq 0 -and $list -ne $null) {
      $hIcon = [IntPtr]::Zero
      $got = $list.GetIcon($info.iIcon, 1, [ref]$hIcon)  # ILD_TRANSPARENT
      if ($got -eq 0 -and $hIcon -ne [IntPtr]::Zero) { return $hIcon }
    }
  } catch {
  }
  return [IntPtr]::Zero
}

function Get-FallbackIcon([string]$path) {
  $info = New-Object OrgShellIcon+SHFILEINFO
  $size = [System.Runtime.InteropServices.Marshal]::SizeOf($info)
  # SHGFI_ICON (0x100) | SHGFI_LARGEICON (0x0)
  [void][OrgShellIcon]::SHGetFileInfo($path, 0, [ref]$info, $size, 0x100)
  return $info.hIcon
}

$result = @{}
foreach ($p in $paths) {
  if ([string]::IsNullOrEmpty($p)) { continue }
  $hIcon = Get-JumboIcon $p
  if ($hIcon -eq [IntPtr]::Zero) { $hIcon = Get-FallbackIcon $p }
  if ($hIcon -eq [IntPtr]::Zero) { continue }

  try {
    $bitmap = [System.Drawing.Icon]::FromHandle($hIcon).ToBitmap()
    if ($bitmap.Width -ge 96 -and $bitmap.Width -ne 128) {
      $resized = New-Object System.Drawing.Bitmap 128, 128
      $graphics = [System.Drawing.Graphics]::FromImage($resized)
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $graphics.DrawImage($bitmap, 0, 0, 128, 128)
      $graphics.Dispose()
      $bitmap.Dispose()
      $bitmap = $resized
    }
    $stream = New-Object System.IO.MemoryStream
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $result[$p] = [Convert]::ToBase64String($stream.ToArray())
    $stream.Dispose()
    $bitmap.Dispose()
  } catch {
  } finally {
    [void][OrgShellIcon]::DestroyIcon($hIcon)
  }
}

$json = $result | ConvertTo-Json -Compress -Depth 4
if (-not $json) { $json = '{}' }
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($OutputFile, $json, $utf8)
