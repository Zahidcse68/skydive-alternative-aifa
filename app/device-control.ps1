param(
  [string]$Action = '',
  [int]$Value = -1,
  [switch]$Server
)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$code = @'
using System;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr pNotify);
  int UnregisterControlChangeNotify(IntPtr pNotify);
  int GetChannelCount(out uint pnChannelCount);
  int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int GetMasterVolumeLevel(out float pfLevelDB);
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int NotImpl1();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
public struct PHYSICAL_MONITOR {
  public IntPtr hPhysicalMonitor;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
  public string szPhysicalMonitorDescription;
}

public static class AifaDevice {
  static IAudioEndpointVolume Endpoint() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev;
    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out dev));
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    object obj;
    Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out obj));
    return (IAudioEndpointVolume)obj;
  }
  public static int GetVolume() {
    float level;
    Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out level));
    return (int)Math.Round(level * 100);
  }
  public static int SetVolume(int pct) {
    float level = Math.Max(0f, Math.Min(1f, pct / 100f));
    var ep = Endpoint();
    Marshal.ThrowExceptionForHR(ep.SetMute(false, Guid.Empty));
    Marshal.ThrowExceptionForHR(ep.SetMasterVolumeLevelScalar(level, Guid.Empty));
    return (int)Math.Round(level * 100);
  }
  public static void SetMute(bool mute) {
    Marshal.ThrowExceptionForHR(Endpoint().SetMute(mute, Guid.Empty));
  }

  [DllImport("user32.dll")]
  static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
  [DllImport("user32.dll")]
  static extern IntPtr GetDesktopWindow();
  [DllImport("dxva2.dll", SetLastError = true)]
  static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, out uint pdwNumberOfPhysicalMonitors);
  [DllImport("dxva2.dll", SetLastError = true)]
  static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, uint dwPhysicalMonitorArraySize, [Out] PHYSICAL_MONITOR[] pPhysicalMonitorArray);
  [DllImport("dxva2.dll", SetLastError = true)]
  static extern bool DestroyPhysicalMonitors(uint dwPhysicalMonitorArraySize, PHYSICAL_MONITOR[] pPhysicalMonitorArray);
  [DllImport("dxva2.dll", SetLastError = true)]
  static extern bool GetMonitorBrightness(IntPtr hMonitor, out uint pdwMinimumBrightness, out uint pdwCurrentBrightness, out uint pdwMaximumBrightness);
  [DllImport("dxva2.dll", SetLastError = true)]
  static extern bool SetMonitorBrightness(IntPtr hMonitor, uint dwNewBrightness);

  public static int DdcGetBrightness() {
    IntPtr hMon = MonitorFromWindow(GetDesktopWindow(), 1);
    uint count;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMon, out count) || count == 0) return -1;
    var mons = new PHYSICAL_MONITOR[count];
    if (!GetPhysicalMonitorsFromHMONITOR(hMon, count, mons)) return -1;
    try {
      uint min, cur, max;
      if (!GetMonitorBrightness(mons[0].hPhysicalMonitor, out min, out cur, out max) || max <= min) return -1;
      return (int)Math.Round(((double)(cur - min) / (max - min)) * 100.0);
    } finally {
      DestroyPhysicalMonitors(count, mons);
    }
  }

  public static int DdcSetBrightness(int pct) {
    IntPtr hMon = MonitorFromWindow(GetDesktopWindow(), 1);
    uint count;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMon, out count) || count == 0) return -1;
    var mons = new PHYSICAL_MONITOR[count];
    if (!GetPhysicalMonitorsFromHMONITOR(hMon, count, mons)) return -1;
    try {
      uint min, cur, max;
      if (!GetMonitorBrightness(mons[0].hPhysicalMonitor, out min, out cur, out max) || max <= min) return -1;
      int clamped = Math.Max(0, Math.Min(100, pct));
      uint raw = min + (uint)Math.Round((clamped / 100.0) * (max - min));
      if (!SetMonitorBrightness(mons[0].hPhysicalMonitor, raw)) return -1;
      return clamped;
    } finally {
      DestroyPhysicalMonitors(count, mons);
    }
  }
}
'@
Add-Type -TypeDefinition $code

function Clamp([int]$n) {
  if ($n -lt 0) { return 0 }
  if ($n -gt 100) { return 100 }
  return $n
}

function Invoke-DeviceAction([string]$act, [int]$val) {
  if ($act -like 'volume_*') {
    switch ($act) {
      'volume_mute' {
        [AifaDevice]::SetMute($true)
        return 'Volume muted.'
      }
      'volume_unmute' {
        [AifaDevice]::SetMute($false)
        $cur = [AifaDevice]::GetVolume()
        return "Volume unmuted at $cur%."
      }
      'volume_set' {
        $next = Clamp $val
        $cur = [AifaDevice]::SetVolume($next)
        return "Volume set to $cur%."
      }
      'volume_up' {
        $delta = if ($val -gt 0) { $val } else { 10 }
        $cur = Clamp (([AifaDevice]::GetVolume()) + $delta)
        $out = [AifaDevice]::SetVolume($cur)
        return "Volume set to $out%."
      }
      'volume_down' {
        $delta = if ($val -gt 0) { $val } else { 10 }
        $cur = Clamp (([AifaDevice]::GetVolume()) - $delta)
        $out = [AifaDevice]::SetVolume($cur)
        return "Volume set to $out%."
      }
      default { throw "Unsupported volume action: $act" }
    }
  }

  if ($act -like 'brightness_*') {
    $methods = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($methods) {
      $curObj = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue | Select-Object -First 1
      $cur = if ($curObj) { [int]$curObj.CurrentBrightness } else { 50 }
      $next = switch ($act) {
        'brightness_set' { Clamp $val }
        'brightness_up' {
          $delta = if ($val -gt 0) { $val } else { 10 }
          Clamp ($cur + $delta)
        }
        'brightness_down' {
          $delta = if ($val -gt 0) { $val } else { 10 }
          Clamp ($cur - $delta)
        }
        default { throw "Unsupported brightness action: $act" }
      }
      Invoke-CimMethod -InputObject $methods -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]$next } | Out-Null
      return "Brightness set to $next%."
    }
    $ddcCur = [AifaDevice]::DdcGetBrightness()
    if ($ddcCur -ge 0) {
      $next = switch ($act) {
        'brightness_set' { Clamp $val }
        'brightness_up' {
          $delta = if ($val -gt 0) { $val } else { 10 }
          Clamp ($ddcCur + $delta)
        }
        'brightness_down' {
          $delta = if ($val -gt 0) { $val } else { 10 }
          Clamp ($ddcCur - $delta)
        }
        default { throw "Unsupported brightness action: $act" }
      }
      $res = [AifaDevice]::DdcSetBrightness($next)
      if ($res -ge 0) { return "Brightness set to $res%." }
    }
    throw 'This display does not support software brightness control.'
  }

  throw "Unsupported device action: $act"
}

if ($Server) {
  [Console]::WriteLine('READY')
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    if (-not $line) { continue }
    try {
      $req = $line | ConvertFrom-Json
      $v = if ($null -ne $req.value) { [int]$req.value } else { -1 }
      $msg = Invoke-DeviceAction ([string]$req.action) $v
      [Console]::WriteLine((@{ ok = $true; message = $msg } | ConvertTo-Json -Compress))
    } catch {
      [Console]::WriteLine((@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress))
    }
  }
  exit 0
}

if (-not $Action) { throw 'Missing -Action' }
Write-Output (Invoke-DeviceAction $Action $Value)
