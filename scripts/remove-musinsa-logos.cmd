@echo off
setlocal
set "LOGO_PYTHON=%~dp0..\.video-tools\logo-venv\Scripts\python.exe"
if not exist "%LOGO_PYTHON%" (
  echo Missing logo venv. See scripts/remove-musinsa-logo.md for setup.
  exit /b 1
)
"%LOGO_PYTHON%" -u "%~dp0remove-musinsa-logos.py" %*
exit /b %errorlevel%
