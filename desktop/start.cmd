@echo off
rem Builds the app from the code as it is now and opens it. Close the app before running this again.
cd /d "%~dp0"
where npm >nul 2>nul || (echo Node.js is missing: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (call npm install || (pause & exit /b 1))
if not exist ..\node_modules (call npm --prefix .. install || (pause & exit /b 1))
call npm start -- %* || (echo. & echo That did not work, see above. & pause & exit /b 1)
