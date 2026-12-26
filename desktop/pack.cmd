@echo off
rem Packs the app into the release folder, as a zip and ready to run in win-unpacked. Nothing is published, and it doesn't update itself.
cd /d "%~dp0"
where npm >nul 2>nul || (echo Node.js is missing: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (call npm install || (pause & exit /b 1))
if not exist ..\node_modules (call npm --prefix .. install || (pause & exit /b 1))
call npm run pack || (echo. & echo That did not work, see above. & pause & exit /b 1)
explorer release
