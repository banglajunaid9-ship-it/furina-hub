@echo off
title Furina Protector
cd /d "%~dp0"
echo Starting Furina Protector...
echo A browser tab will open. Close this window to stop the app.
echo.
python "%~dp0tools\app.py"
pause
