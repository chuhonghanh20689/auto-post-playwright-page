@echo off
setlocal

REM ============================================================
REM DAO BÁNH QUY - DAILY AUTOMATION
REM Project root:
REM C:\Users\ADMIN\OneDrive\Desktop\auto post playwright - page
REM
REM DAILY FLOW:
REM   1) Check shared captions/current.json against currentCampaign.
REM      - If shared captions are missing or belong to another campaign,
REM        generate-captions.ts generates the shared set only.
REM      - If captions already match currentCampaign, generation is skipped.
REM   2) prepare-daily-batch.ts
REM   3) post-daily.ts
REM ============================================================

REM This BAT lives in fbpost\
REM Move to project root so the root .env is available.
cd /d "%~dp0.."

if not exist "fbpost\logs" mkdir "fbpost\logs"

echo.
echo [0/4] Selecting campaign from shared monthly calendar...
call npx.cmd tsx fbpost\select-campaign.ts
if errorlevel 1 (
    echo.
    echo [ERROR] Could not select campaign from shared campaign-calendar.json.
    echo Check the shared calendar in the autopost folder.
    exit /b 1
)

set LOG_FILE=fbpost\logs\daily-%date:~10,4%-%date:~4,2%-%date:~7,2%.log

echo.
echo ============================================================
echo START DAILY AUTOMATION
echo %date% %time%
echo ============================================================
echo.

echo [1/3] Checking shared captions (generate once per 4-day cycle)...
call npx.cmd tsx fbpost\ensure-shared-captions.ts
if errorlevel 1 (
    echo [ERROR] Shared caption check/generation failed.
    exit /b 1
)
echo [OK] Shared caption set is ready.

echo.
echo [2/3] Preparing today's 25-group batch...
call npx.cmd tsx fbpost\prepare-daily-batch.ts >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    echo.
    echo [ERROR] prepare-daily-batch.ts failed.
    echo See: %LOG_FILE%
    echo.
    exit /b 1
)
echo.
echo [OK] Daily batch prepared.
echo.
echo [3/3] Starting Facebook posting...
call npx.cmd tsx fbpost\post-daily.ts >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    echo.
    echo [ERROR] post-daily.ts failed.
    echo See: %LOG_FILE%
    echo.
    exit /b 1
)
echo.
echo ============================================================
echo DAILY AUTOMATION FINISHED
echo %date% %time%
echo ============================================================
echo.
echo Log: %LOG_FILE%

endlocal
