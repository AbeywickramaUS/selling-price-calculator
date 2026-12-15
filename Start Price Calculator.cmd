@echo off
title LKR Selling Price Calculator
cd /d "%~dp0"
echo Starting LKR Selling Price Calculator...
echo.
echo Open on this PC:  http://localhost:8080
echo Open on mobile:   http://YOUR-PC-IP:8080 (same Wi-Fi)
echo.
start "" "http://localhost:8080"
where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8080 --bind 0.0.0.0
) else (
  where npx >nul 2>nul
  if %errorlevel%==0 (
    npx --yes serve -l tcp://0.0.0.0:8080 .
  ) else (
    echo Neither Python nor npx was found. Opening index.html directly.
    start "" "%~dp0index.html"
    pause
  )
)
