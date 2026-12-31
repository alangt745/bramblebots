@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js first from https://nodejs.org then run this again. & pause & exit /b)
if not exist node_modules call npm install --omit=dev
npm start
pause
