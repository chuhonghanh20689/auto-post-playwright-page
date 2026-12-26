@echo off
setlocal
cd /d "%~dp0.."

echo.
echo ==========================================
echo   DAO BANH QUY - INSTAGRAM + THREADS
echo ==========================================
echo.

call npx.cmd tsx fbpost\post-social.ts
set SOCIAL_EXIT=%ERRORLEVEL%

if not "%SOCIAL_EXIT%"=="0" (
  echo.
  echo [ERROR] Instagram/Threads publisher failed.
  exit /b %SOCIAL_EXIT%
)

echo.
echo [OK] Instagram + Threads publisher finished.
echo.
endlocal
