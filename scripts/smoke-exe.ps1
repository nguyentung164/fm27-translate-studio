param(
  [string]$ExePath = "src-tauri\target\release\fm27-translate-studio.exe",
  [int]$WarmupSeconds = 5
)

$ErrorActionPreference = "Stop"
$resolvedExe = (Resolve-Path $ExePath).Path

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SmokeWin32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  public static IntPtr FindMainWindow(int pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((hWnd, lParam) => {
      uint wpid;
      GetWindowThreadProcessId(hWnd, out wpid);
      if (wpid == (uint)pid && IsWindowVisible(hWnd)) {
        RECT r;
        if (GetWindowRect(hWnd, out r) && (r.Right - r.Left) >= 900 && (r.Bottom - r.Top) >= 550) {
          found = hWnd;
          return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@

# Clean-machine simulation: fresh empty APPDATA + LOCALAPPDATA + WebView2 profile
$sandboxRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("fm27_smoke_clean_" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$cleanRoaming = Join-Path $sandboxRoot "Roaming"
$cleanLocal = Join-Path $sandboxRoot "Local"
$cleanWv2 = Join-Path $sandboxRoot "WebView2"
New-Item -ItemType Directory -Force -Path $cleanRoaming, $cleanLocal, $cleanWv2 | Out-Null

$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $resolvedExe
$psi.UseShellExecute = $false
$psi.Environment["APPDATA"] = $cleanRoaming
$psi.Environment["LOCALAPPDATA"] = $cleanLocal
$psi.Environment["WEBVIEW2_USER_DATA_FOLDER"] = $cleanWv2

$proc = [System.Diagnostics.Process]::Start($psi)

try {
  $hwnd = [IntPtr]::Zero
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 300
    $proc.Refresh()
    if ($proc.HasExited) {
      throw "Standalone .exe exited prematurely with code $($proc.ExitCode)"
    }
    $hwnd = [SmokeWin32]::FindMainWindow($proc.Id)
    if ($hwnd -ne [IntPtr]::Zero) { break }
  }
  if ($hwnd -eq [IntPtr]::Zero) {
    throw "Main window did not appear within timeout for PID $($proc.Id)"
  }

  Start-Sleep -Seconds $WarmupSeconds
  $proc.Refresh()
  if ($proc.HasExited) {
    throw "Standalone .exe crashed during startup warmup (code $($proc.ExitCode))"
  }

  $r = New-Object SmokeWin32+RECT
  [SmokeWin32]::GetWindowRect($hwnd, [ref]$r) | Out-Null
  $w = $r.Right - $r.Left
  $h = $r.Bottom - $r.Top

  # Capture and verify real rendered studio content (not blank / not Edge localhost-refused gray page)
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  $ok = [SmokeWin32]::PrintWindow($hwnd, $hdc, 2)
  $g.ReleaseHdc($hdc)
  $g.Dispose()

  if (-not $ok) {
    $bmp.Dispose()
    throw "PrintWindow failed on standalone .exe window"
  }

  # Sample pixels across top-left brand & main area:
  # Our studio uses dark slate canvas (#090c12 / #0e131c) + emerald accent (#10b981 / rgb(16,185,129)),
  # whereas Edge "can't reach this page" is uniform dark gray (#2b2b2b) with blue button (#0078d4) and 0 emerald pixels.
  $emeraldHits = 0
  $distinctColors = New-Object 'System.Collections.Generic.HashSet[int]'
  for ($y = 6; $y -lt [Math]::Min($h, 800); $y += 12) {
    for ($x = 6; $x -lt [Math]::Min($w, 1300); $x += 12) {
      $c = $bmp.GetPixel($x, $y)
      [void]$distinctColors.Add(($c.R -shl 16) -bor ($c.G -shl 8) -bor $c.B)
      if ($c.G -gt 130 -and ($c.G - $c.R) -gt 45) {
        $emeraldHits++
      }
    }
  }
  $bmp.Dispose()

  if ($distinctColors.Count -lt 15) {
    throw "Window looks blank/unrendered (only $($distinctColors.Count) distinct sampled colors)"
  }
  if ($emeraldHits -lt 3) {
    throw "Standalone .exe did not render FM27 Studio UI (0 emerald accent pixels detected — check if built via 'tauri build --no-bundle' instead of raw cargo!)"
  }

  # Verify graceful close works via real WM_CLOSE on the visible Tauri window -> onCloseRequested -> allow-destroy!
  $sentClose = [SmokeWin32]::PostMessage($hwnd, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
  if (-not $sentClose) {
    throw "PostMessage(WM_CLOSE) returned false on main window $hwnd"
  }
  $exitedGracefully = $proc.WaitForExit(5000)
  if (-not $exitedGracefully) {
    throw "Window refused to close gracefully on WM_CLOSE! Check core:window:allow-destroy permission & onCloseRequested handler."
  }

  Write-Host "SMOKE_EXE_PASS: $resolvedExe booted cleanly in isolated APPDATA ($w x $h, $($distinctColors.Count) colors, $emeraldHits studio accent hits) and closed gracefully via WM_CLOSE!"
} finally {
  if ($proc -and -not $proc.HasExited) {
    $proc.Kill()
  }
  Start-Sleep -Milliseconds 300
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $sandboxRoot
}
