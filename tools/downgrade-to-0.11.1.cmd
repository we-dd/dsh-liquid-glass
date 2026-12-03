@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0downgrade-to-0.11.1.ps1"
echo.
echo 脚本结束，按任意键关闭窗口。
pause >nul
