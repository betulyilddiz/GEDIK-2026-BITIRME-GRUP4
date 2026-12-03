@echo off
setlocal
set "ROOTLENS_SKIP_BUILD=1"
if exist "%~dp0.env" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0rootlens\gemini-enable.ps1"
) else (
    call "%~dp0rootlens\astronomy-live.cmd"
)
