@echo off
setlocal
cd /d "%~dp0"

echo.
echo ==========================================
echo    DAO BANH QUY - FACEBOOK PAGE + SOCIAL
echo ==========================================
echo.

echo [0/3] Selecting campaign from shared monthly calendar + cutoff rules...
call npx.cmd tsx select-campaign.ts
if errorlevel 1 (
    echo [ERROR] Campaign selection failed. Check campaign-calendar.json and campaign-cutoff.json in the shared autopost folder.
    exit /b 1
)

echo [1/3] Checking current campaign...

for /f "delims=" %%A in ('node -e "const fs=require('fs'); const cfg=JSON.parse(fs.readFileSync('config/campaign-config.json','utf8')); const c=cfg.currentCampaign||cfg.campaign||cfg.current; let s='GENERATE'; try { const x=JSON.parse(fs.readFileSync('data/captions.json','utf8')); if(x.campaign===c && Array.isArray(x.captions) && x.captions.length>=25) s='SKIP'; } catch(e) {} console.log(s);"') do set CAPTION_STATUS=%%A

if /i "%CAPTION_STATUS%"=="GENERATE" (
    echo [CAMPAIGN CHANGED] Generating captions...
    call npx.cmd tsx generate-captions.ts
    if errorlevel 1 (
        echo [ERROR] Caption generation failed.
        exit /b 1
    )
    echo [OK] Captions generated.
) else (
    echo [OK] Captions already match current campaign.
)

echo.
echo [2/3] Posting ONE Facebook Page post...
echo.
call npx.cmd tsx post-personal-profile.ts
if errorlevel 1 (
    echo.
    echo [ERROR] Facebook Page post failed. Social publishing will not start.
    exit /b 1
)

echo.
echo [3/3] Posting the same post to Instagram + Threads...
echo.
call "%~dp0run-social-post.bat"
set SOCIAL_EXIT=%ERRORLEVEL%

if not "%SOCIAL_EXIT%"=="0" (
    echo.
    echo [WARNING] Facebook Page post completed, but Instagram/Threads had an error.
    echo           Retry only social with run-social-post.bat.
) else (
    echo [OK] Instagram + Threads finished.
)

echo.
echo ==========================================
echo   DAO BANH QUY - FINISHED
echo ==========================================
echo   Facebook Page: completed
echo   Instagram + Threads exit code: %SOCIAL_EXIT%
echo ==========================================
echo.
endlocal & exit /b 0
