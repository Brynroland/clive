@echo off
setlocal
title Brynetic Church Live - Windows Installer Builder
echo.
echo ================================================
echo   Brynetic Church Live - Windows App Builder
echo ================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Please install Node.js 20.19+ from https://nodejs.org/
  pause
  exit /b 1
)

echo [1/2] Installing locked project dependencies...
call npm ci
if errorlevel 1 (
  echo [ERROR] npm ci failed.
  pause
  exit /b 1
)

echo [2/2] Testing, building, and packaging Windows installer and portable EXE...
call npm run build:win
if errorlevel 1 (
  echo [ERROR] Windows test/build/package failed.
  pause
  exit /b 1
)

echo.
echo ================================================
echo   DONE! Check the "release" folder for your .exe
echo ================================================
echo.
pause
