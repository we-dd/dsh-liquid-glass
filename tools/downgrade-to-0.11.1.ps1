# 把 DSH Desktop 从 0.14.1 降级回 0.11.1，并重新应用窗口圆角补丁。
#
# 双击同目录的 downgrade-to-0.11.1.cmd 即可（会自动用 PowerShell 运行本脚本）。
# 它会：备份配置 -> 关闭应用 -> 静默安装 0.11.1 -> 重打圆角补丁 -> 重新启动。
# 注意：关闭应用会中断当前正在进行的对话会话。

$ErrorActionPreference = 'Stop'

$installer = 'D:\Chrome download\dsh-desktop-windows-x64-setup.exe'
$patcher = 'D:\harness\dsh-liquid-glass\tools\patch-shell.cjs'
$node = 'C:\Users\De Ronaldinho\AppData\Roaming\dsh-desktop\harness\.desktop-bin\node.cmd'
$exe = 'D:\DeepSeek Harness\DSH Desktop\DSH Desktop.exe'
$profile = Join-Path $env:APPDATA 'dsh-desktop\harness\profiles'
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$backup = Join-Path $env:APPDATA "dsh-desktop\profile-backup-$stamp"
$log = Join-Path $env:TEMP "dsh-downgrade-$stamp.log"

function Say([string] $message) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $message
    Write-Host $line
    Add-Content -Path $log -Value $line -Encoding UTF8
}

Say "日志文件: $log"

if (-not (Test-Path $installer)) { Say "找不到安装包: $installer"; exit 1 }
Say ("安装包版本: " + (Get-Item $installer).VersionInfo.ProductVersion)

if (Test-Path $profile) {
    Say "备份配置目录 -> $backup"
    Copy-Item -Path $profile -Destination $backup -Recurse -Force
}

Say '关闭 DSH Desktop…'
Get-Process 'DSH Desktop' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 3

Say '静默安装 0.11.1（可能需要几十秒，请勿关闭此窗口）…'
$proc = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
Say ("安装程序退出码: " + $proc.ExitCode)

if (-not (Test-Path $exe)) { Say "安装后找不到主程序，停止"; exit 1 }
Say ("当前版本: " + (Get-Item $exe).VersionInfo.ProductVersion)

if (Test-Path $patcher) {
    Say '重新应用窗口圆角补丁…'
    & $node $patcher 2>&1 | Tee-Object -FilePath $log -Append | Out-Host
} else {
    Say "找不到补丁脚本: $patcher"
}

Say '启动 DSH Desktop…'
Start-Process -FilePath $exe
Say '完成。如果窗口圆角没回来，手动再跑一次补丁脚本然后重启应用。'
Start-Sleep -Seconds 2
