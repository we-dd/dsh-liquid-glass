# 把 DSH Desktop 升级回 0.14.1（会话数据是它写的格式），再重打窗口补丁并启动。
$ErrorActionPreference = 'Stop'

$installer = Join-Path $env:LOCALAPPDATA 'dsh-desktop-updater\dsh-desktop-windows-x64-setup.exe'
$patcher = 'D:\harness\dsh-liquid-glass\tools\patch-shell.cjs'
$node = 'C:\Users\De Ronaldinho\AppData\Roaming\dsh-desktop\harness\.desktop-bin\node.cmd'
$exe = 'D:\DeepSeek Harness\DSH Desktop\DSH Desktop.exe'
$profile = Join-Path $env:APPDATA 'dsh-desktop\harness\profiles'
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$backup = Join-Path $env:APPDATA "dsh-desktop\profile-backup-$stamp"
$log = Join-Path $env:TEMP "dsh-upgrade-$stamp.log"

function Say([string] $message) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $message
    Write-Host $line
    Add-Content -Path $log -Value $line -Encoding UTF8
}

Say "日志: $log"
if (-not (Test-Path $installer)) { Say "找不到安装包: $installer"; exit 1 }
Say ("安装包版本: " + (Get-Item $installer).VersionInfo.ProductVersion)

if (Test-Path $profile) {
    Say "备份配置 -> $backup"
    Copy-Item -Path $profile -Destination $backup -Recurse -Force
}

Say '关闭 DSH Desktop…'
Get-Process 'DSH Desktop' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 4

Say '静默安装 0.14.1…'
$proc = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
Say ("安装退出码: " + $proc.ExitCode)
if (-not (Test-Path $exe)) { Say '安装后找不到主程序'; exit 1 }
Say ("当前版本: " + (Get-Item $exe).VersionInfo.ProductVersion)

if ((Test-Path $patcher) -and (Test-Path $node)) {
    Say '重新应用窗口补丁…'
    & $node $patcher 2>&1 | Tee-Object -FilePath $log -Append | Out-Host
} else {
    Say '跳过补丁（脚本或 node 不在）'
}

Say '启动 DSH Desktop…'
Start-Process -FilePath $exe
Say '完成。'
Start-Sleep -Seconds 2
