Stop-Process -Name 'DSH Desktop' -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 6
Get-Process 'DSH Desktop' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
Start-Process -FilePath 'D:\DeepSeek Harness\DSH Desktop\DSH Desktop.exe'
