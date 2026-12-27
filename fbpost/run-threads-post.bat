@echo off
setlocal
cd /d "%~dp0.."
echo.
echo ==========================================
echo DAO BANH QUY - THREADS ONLY (PLAYWRIGHT)
echo ==========================================
echo.
call npx.cmd tsx fbpost\post-social.ts threads
set SOCIAL_EXIT=%ERRORLEVEL%
if not "%SOCIAL_EXIT%"=="0" (
  echo.
  echo [ERROR] Threads publisher failed.
  exit /b %SOCIAL_EXIT%
)
echo.
echo [OK] Threads publisher finished.
endlocal
