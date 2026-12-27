@echo off
setlocal
cd /d "%~dp0.."
echo.
echo ==========================================
echo DAO BANH QUY - INSTAGRAM ONLY (PLAYWRIGHT)
echo ==========================================
echo.
call npx.cmd tsx fbpost\post-social.ts instagram
set SOCIAL_EXIT=%ERRORLEVEL%
if not "%SOCIAL_EXIT%"=="0" (
  echo.
  echo [ERROR] Instagram publisher failed.
  exit /b %SOCIAL_EXIT%
)
echo.
echo [OK] Instagram publisher finished.
endlocal
