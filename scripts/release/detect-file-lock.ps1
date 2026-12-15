param([string]$Path)

# 通过 Windows Restart Manager 定位持有指定文件句柄的进程
# 输出约定（保持 ASCII，避免 PowerShell 5.1 无 BOM 中文乱码）：
#   LOCKER PID=xxx App=xxx Exe=xxx   —— 检测到占用进程（可能多行）
#   NOLOCKER                          —— 未检测到占用进程（可能为系统级锁定）
#   ERROR <消息>                      —— 检测过程异常

$sig = @'
using System;
using System.Runtime.InteropServices;
public static class RmLocker {
    [StructLayout(LayoutKind.Sequential)]
    public struct RM_UNIQUE_PROCESS {
        public int dwProcessId;
        public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime;
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct RM_PROCESS_INFO {
        public RM_UNIQUE_PROCESS Process;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string strAppName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=64)] public string strServiceShortName;
        public int ApplicationType;
        public uint AppStatus;
        public uint TSSessionId;
        [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;
    }
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)]
    public static extern int RmStartSession(out uint pSessionHandle, int dwSessionFlags, string strSessionKey);
    [DllImport("rstrtmgr.dll")]
    public static extern int RmEndSession(uint pSessionHandle);
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)]
    public static extern int RmRegisterResources(uint pSessionHandle, uint nFiles, string[] rgsFilenames, uint nApplications, RM_UNIQUE_PROCESS[] rgApplications, uint nServices, string[] rgsServiceNames);
    [DllImport("rstrtmgr.dll")]
    public static extern int RmGetList(uint dwSessionHandle, out uint pnProcInfoNeeded, ref uint pnProcInfo, [In, Out] RM_PROCESS_INFO[] rgAffectedApps, ref uint lpdwRebootReasons);
}
'@

try {
  Add-Type -TypeDefinition $sig -ErrorAction SilentlyContinue

  $session = [uint32]0
  $sessionKey = [Guid]::NewGuid().ToString()
  [void][RmLocker]::RmStartSession([ref]$session, 0, $sessionKey)
  try {
    [void][RmLocker]::RmRegisterResources($session, 1, @($Path), 0, $null, 0, $null)
    $needed = [uint32]0
    $count = [uint32]0
    $reasons = [uint32]0
    [void][RmLocker]::RmGetList($session, [ref]$needed, [ref]$count, $null, [ref]$reasons)
    if ($needed -gt 0) {
      $infos = New-Object 'RmLocker+RM_PROCESS_INFO[]' $needed
      $count = $needed
      [void][RmLocker]::RmGetList($session, [ref]$needed, [ref]$count, $infos, [ref]$reasons)
      for ($i = 0; $i -lt $count; $i++) {
        $procId = $infos[$i].Process.dwProcessId
        $process = Get-Process -Id $procId -ErrorAction SilentlyContinue
        $name = if ($process) { $process.ProcessName } else { $infos[$i].strAppName }
        $exePath = if ($process -and $process.Path) { $process.Path } else { '' }
        Write-Output ("LOCKER PID={0} App={1} Exe={2}" -f $procId, $name, $exePath)
      }
    } else {
      Write-Output "NOLOCKER"
    }
  } finally {
    [void][RmLocker]::RmEndSession($session)
  }
} catch {
  Write-Output ("ERROR {0}" -f $_.Exception.Message)
}
