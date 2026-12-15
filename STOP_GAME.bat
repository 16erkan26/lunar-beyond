@echo off
rem LUNAR: BEYOND - 4173 (oyun) ve 5173 (gelistirme) portlarindaki sunuculari kapatir.
setlocal EnableExtensions
chcp 65001 >nul
title LUNAR: BEYOND - Durdur
rem Dil bagimsiz: PowerShell Get-NetTCPConnection (Windows 8 / Server 2012 ve sonrasi).
powershell -NoProfile -Command "$ids = Get-NetTCPConnection -LocalPort 4173,5173 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 0 }; if (-not $ids) { exit 2 }; foreach ($i in $ids) { Write-Host ('  PID ' + $i + ' kapatiliyor...'); Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }; exit 0"
if "%errorlevel%"=="0" (
  echo  Sunucu kapatıldı.
) else if "%errorlevel%"=="2" (
  echo  Çalışan bir LUNAR: BEYOND sunucusu bulunamadı.
) else (
  echo  [HATA] Sunucu kapatılamadı. Oyun penceresini ^(siyah komut penceresi^) elle kapatın.
)
echo.
echo  Kapatmak için bir tuşa basın...
pause >nul
endlocal
