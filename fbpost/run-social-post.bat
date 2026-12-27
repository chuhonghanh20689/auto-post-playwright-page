@echo off
setlocal
cd /d "%~dp0.."
echo.
echo ==========================================
echo DAO BANH QUY - INSTAGRAM + THREADS (PLAYWRIGHT)
echo ==========================================
echo.
call npx.cmd tsx fbpost\post-social.ts both
set SOCIAL_EXIT=%ERRORLEVEL%
if not "%SOCIAL_EXIT%"=="0" (
  echo.
  echo [ERROR] Instagram/Threads publisher failed. Facebook files were not changed.
  exit /b %SOCIAL_EXIT%
)
echo.
echo [OK] Social publisher finished.
endlocal
