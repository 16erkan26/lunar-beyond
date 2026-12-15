@echo off
rem LUNAR: BEYOND - Gelistirici modu (canli yenileme, http://localhost:5173/)
setlocal EnableExtensions
chcp 65001 >nul
title LUNAR: BEYOND - Geliştirme
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo  [HATA] Node.js bulunamadı. İndirme adresi: https://nodejs.org/tr/download
  goto :fail
)
if not exist "node_modules\.bin\vite.cmd" (
  echo  Bağımlılıklar kuruluyor...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo  [HATA] npm install başarısız oldu.
    goto :fail
  )
)
echo  Geliştirme sunucusu: http://localhost:5173/  ^(kapatmak için Ctrl+C^)
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start "" "http://localhost:5173/""
call npx vite --port 5173 --strictPort
if errorlevel 1 (
  echo  [HATA] Geliştirme sunucusu başlatılamadı ^(port 5173 dolu olabilir: STOP_GAME.bat^).
  goto :fail
)
endlocal
exit /b 0
:fail
echo.
echo  Kapatmak için bir tuşa basın...
pause >nul
endlocal
exit /b 1
