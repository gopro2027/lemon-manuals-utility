@echo off
setlocal
cd /d "%~dp0"
rem Change this number to use a different port
if not defined PORT set PORT=3100
title Manual Search
where node >nul 2>nul || (echo Node.js is not installed. Get version 22.15 or newer from https://nodejs.org and run this again. & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=15)?0:1)" || (echo Node.js is too old. Get version 22.15 or newer from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist node_modules (call npm ci || (pause & exit /b 1))
if not exist .env.local (call npm run -s setup || (pause & exit /b 1))
if not exist .next\BUILD_ID (call npm run build || (pause & exit /b 1))
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:%PORT%"
echo Manual Search: http://127.0.0.1:%PORT%
echo Close this window to stop it.
call npm start
pause
