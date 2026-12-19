# How loud the Claude desktop app sounds, for the Narsil Mastermind window's voice band during a Claude call: writes,
# about 20 times a second, one line with the loudest peak (0 to 1) of the Claude app's audio sessions on every active
# output device, as Windows' volume mixer meters it. It reads only that level, never the sound itself. Started by the
# window (claude-level.cjs), which stops it; it also stops once the process that started it is gone.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
param([Parameter(Mandatory)] [int]$Parent)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace MastermindLevel {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}

  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
  }

  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection {
    int GetCount(out int count);
    int Item(int index, out IMMDevice device);
  }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
  }

  [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr groupingParam, int flags, out IntPtr control);
    int GetSimpleAudioVolume(IntPtr groupingParam, int flags, out IntPtr volume);
    int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
  }

  [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    int GetCount(out int count);
    int GetSession(int index, out IAudioSessionControl2 session);
  }

  [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName(out IntPtr name);
    int SetDisplayName(IntPtr name, IntPtr context);
    int GetIconPath(out IntPtr path);
    int SetIconPath(IntPtr path, IntPtr context);
    int GetGroupingParam(out Guid param);
    int SetGroupingParam(ref Guid param, IntPtr context);
    int RegisterAudioSessionNotification(IntPtr client);
    int UnregisterAudioSessionNotification(IntPtr client);
    int GetSessionIdentifier(out IntPtr id);
    int GetSessionInstanceIdentifier(out IntPtr id);
    int GetProcessId(out uint processId);
  }

  [Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioMeterInformation {
    int GetPeakValue(out float peak);
  }

  public static class Meter {
    // eRender, DEVICE_STATE_ACTIVE, CLSCTX_ALL.
    const int Render = 0;
    const int Active = 1;
    const int ClsCtxAll = 23;
    static readonly List<IAudioMeterInformation> meters = new List<IAudioMeterInformation>();

    /** Finds the meters of the audio sessions of these processes on every active output device. */
    public static int Find(uint[] processIds) {
      meters.Clear();
      var wanted = new HashSet<uint>(processIds);
      var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
      IMMDeviceCollection devices;
      enumerator.EnumAudioEndpoints(Render, Active, out devices);
      int deviceCount;
      devices.GetCount(out deviceCount);
      var managerId = typeof(IAudioSessionManager2).GUID;
      for (int d = 0; d < deviceCount; d++) {
        IMMDevice device;
        devices.Item(d, out device);
        object manager;
        if (device.Activate(ref managerId, ClsCtxAll, IntPtr.Zero, out manager) != 0) continue;
        IAudioSessionEnumerator sessions;
        ((IAudioSessionManager2)manager).GetSessionEnumerator(out sessions);
        int sessionCount;
        sessions.GetCount(out sessionCount);
        for (int s = 0; s < sessionCount; s++) {
          IAudioSessionControl2 session;
          sessions.GetSession(s, out session);
          uint processId;
          session.GetProcessId(out processId);
          if (wanted.Contains(processId)) meters.Add((IAudioMeterInformation)session);
        }
      }
      return meters.Count;
    }

    /** The loudest peak now of the meters found, 0 to 1. */
    public static float Peak() {
      float loudest = 0;
      foreach (var meter in meters) {
        float peak;
        if (meter.GetPeakValue(out peak) == 0 && peak > loudest) loudest = peak;
      }
      return loudest;
    }
  }
}
'@
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$found = Get-Date 0
while ($true) {
  # The app's processes and their sessions come and go: found again every two seconds.
  if (((Get-Date) - $found).TotalSeconds -ge 2) {
    if (-not (Get-Process -Id $Parent -ErrorAction SilentlyContinue)) { exit 0 }
    $ids = [uint32[]]@(Get-Process -Name claude -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
    $null = [MastermindLevel.Meter]::Find($ids)
    $found = Get-Date
  }
  [Console]::Out.WriteLine([MastermindLevel.Meter]::Peak().ToString('0.00', $culture))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 50
}
