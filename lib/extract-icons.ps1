param(
  [Parameter(Mandatory = $true)][string]$InputFile,
  [Parameter(Mandatory = $true)][string]$OutputFile
)

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName PresentationCore, WindowsBase

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class OrgShellIcon {
  [StructLayout(LayoutKind.Sequential)]
  public struct SIZE { public int cx; public int cy; }

  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItemImageFactory {
    [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm);
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SHFILEINFO {
    public IntPtr hIcon;
    public int iIcon;
    public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szDisplayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string szTypeName;
  }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern int SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes, ref SHFILEINFO psfi, uint cbFileInfo, uint uFlags);

  [DllImport("user32.dll")]
  public static extern bool DestroyIcon(IntPtr hIcon);

  [DllImport("gdi32.dll")]
  public static extern bool DeleteObject(IntPtr hObject);

  public static IntPtr GetHBitmap(string path, int size) {
    var iid = typeof(IShellItemImageFactory).GUID;
    IShellItemImageFactory factory;
    var hr = SHCreateItemFromParsingName(path, IntPtr.Zero, ref iid, out factory);
    if (hr != 0 || factory == null) return IntPtr.Zero;
    IntPtr hbitmap;
    // SIIGBF_BIGGERSIZEOK (0x1) | SIIGBF_ICONONLY (0x4)
    hr = factory.GetImage(new SIZE { cx = size, cy = size }, 0x5, out hbitmap);
    return hr == 0 ? hbitmap : IntPtr.Zero;
  }

  public static IntPtr GetHIcon(string path) {
    var info = new SHFILEINFO();
    var cb = (uint)Marshal.SizeOf(typeof(SHFILEINFO));
    // SHGFI_ICON (0x100) | SHGFI_LARGEICON (0x0)
    SHGetFileInfo(path, 0, ref info, cb, 0x100);
    return info.hIcon;
  }
}
'@

function Convert-HBitmapToBase64([IntPtr]$hBitmap) {
  $source = [System.Windows.Interop.Imaging]::CreateBitmapSourceFromHBitmap(
    $hBitmap,
    [IntPtr]::Zero,
    [System.Windows.Int32Rect]::Empty,
    [System.Windows.Media.Imaging.BitmapSizeOptions]::FromEmptyOptions()
  )
  $encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
  $encoder.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($source))
  $stream = New-Object System.IO.MemoryStream
  $encoder.Save($stream)
  $base64 = [Convert]::ToBase64String($stream.ToArray())
  $stream.Dispose()
  return $base64
}

function Convert-HIconToBase64([IntPtr]$hIcon) {
  $bitmap = [System.Drawing.Icon]::FromHandle($hIcon).ToBitmap()
  $stream = New-Object System.IO.MemoryStream
  $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
  $base64 = [Convert]::ToBase64String($stream.ToArray())
  $stream.Dispose()
  $bitmap.Dispose()
  return $base64
}

$paths = @()
try {
  $raw = [System.IO.File]::ReadAllText($InputFile, [System.Text.Encoding]::UTF8)
  $parsed = ConvertFrom-Json $raw
  foreach ($item in $parsed) { $paths += $item }
} catch {
  $paths = @()
}

$result = @{}
foreach ($p in $paths) {
  if ([string]::IsNullOrEmpty($p)) { continue }
  $path = $p.Replace('/', '\')

  $hBitmap = [OrgShellIcon]::GetHBitmap($path, 128)
  if ($hBitmap -ne [IntPtr]::Zero) {
    try {
      $result[$p] = Convert-HBitmapToBase64 $hBitmap
    } catch {
    } finally {
      [void][OrgShellIcon]::DeleteObject($hBitmap)
    }
  }

  if (-not $result.ContainsKey($p)) {
    $hIcon = [OrgShellIcon]::GetHIcon($path)
    if ($hIcon -ne [IntPtr]::Zero) {
      try {
        $result[$p] = Convert-HIconToBase64 $hIcon
      } catch {
      } finally {
        [void][OrgShellIcon]::DestroyIcon($hIcon)
      }
    }
  }
}

$json = $result | ConvertTo-Json -Compress -Depth 4
if (-not $json) { $json = '{}' }
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($OutputFile, $json, $utf8)
