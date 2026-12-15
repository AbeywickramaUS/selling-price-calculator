@echo off
title LKR Selling Price Calculator
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  start "" "http://localhost:8080"
  node "%~dp0server.js"
) else (
  echo Node.js was not found. Opening calculator directly in your browser...
  start "" "%~dp0index.html"
)
