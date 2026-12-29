@echo off
cd /d "%~dp0"
set "PYEXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not exist "%PYEXE%" set "PYEXE=python"
"%PYEXE%" -B serve.py --open
if errorlevel 1 pause
