@echo off
rem ============================================================
rem  LUNAR: BEYOND - Oyunu baslat (Windows)
rem  1) Node.js kontrolu  2) gerekirse npm install
rem  3) uretim derlemesi  4) vite preview + varsayilan tarayici
rem  Hata olursa pencere acik kalir ve mesaj gorunur.
rem ============================================================
setlocal EnableExtensions
chcp 65001 >nul
title LUNAR: BEYOND
cd /d "%~dp0"

set "PORT=4173"
set "URL=http://localhost:%PORT%/"

echo.
echo  =============================================
echo     LUNAR: BEYOND  -  Dünya'dan Ay'a
echo  =============================================
echo.

rem ---- 1) Node.js var mi?
where node >nul 2>nul
if errorlevel 1 goto :no_node
where npm >nul 2>nul
if errorlevel 1 goto :no_node

for /f "delims=" %%v in ('node -v') do set "NODEVER=%%v"
echo  [1/4] Node.js bulundu: %NODEVER%
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>=23?0:1)"
if errorlevel 1 goto :old_node

rem ---- 2) Bagimliliklar (yalnizca gerekirse)
set "NEED_INSTALL=0"
if not exist "node_modules\.bin\vite.cmd" set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="0" (
  call npm ls --depth=0 >nul 2>nul
  if errorlevel 1 set "NEED_INSTALL=1"
)
if "%NEED_INSTALL%"=="1" (
  echo  [2/4] Bağımlılıklar kuruluyor ^(ilk çalıştırmada birkaç dakika sürebilir^)...
  if exist "package-lock.json" (
    call npm ci --no-audit --no-fund
  ) else (
    call npm install --no-audit --no-fund
  )
  if errorlevel 1 goto :install_failed
) else (
  echo  [2/4] Bağımlılıklar hazır, kurulum atlandı.
)

rem ---- 3) Derleme
echo  [3/4] Oyun derleniyor...
call npm run build
if errorlevel 1 goto :build_failed

rem ---- 4) Sunucu + tarayici
rem Port kontrolu dil bagimsiz (netstat durum metni Turkce Windows'ta cevrilir).
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>nul
if "%errorlevel%"=="0" goto :port_busy

echo  [4/4] Oyun sunucusu başlatılıyor: %URL%
echo.
echo  Tarayıcı birkaç saniye içinde açılacak. Önerilen: Google Chrome veya Microsoft Edge.
echo  Oyunu kapatmak için bu pencereyi kapatın ya da STOP_GAME.bat dosyasını çalıştırın.
echo.
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start "" "%URL%""
call npx vite preview --port %PORT% --strictPort --host 127.0.0.1
if errorlevel 1 goto :server_failed
goto :end

:no_node
echo.
echo  [HATA] Node.js bulunamadı.
echo.
echo  Oyunu çalıştırmak için Node.js gerekiyor (sürüm 22 LTS önerilir).
echo  İndirme adresi:  https://nodejs.org/tr/download
echo.
echo  Kurulumdan sonra bu pencereyi kapatıp START_GAME.bat dosyasını yeniden çalıştırın.
echo  (Kurulum sırasında "Add to PATH" seçeneği işaretli kalmalıdır.)
goto :fail

:old_node
echo.
echo  [HATA] Node.js sürümü çok eski: %NODEVER%
echo  Gerekli: 20.19 veya üstü ya da 22.12 veya üstü (22 LTS önerilir).
echo  İndirme adresi:  https://nodejs.org/tr/download
goto :fail

:install_failed
echo.
echo  [HATA] Bağımlılıklar kurulamadı (npm install).
echo  - İnternet bağlantınızı kontrol edin (ilk kurulum npm kayıt deposuna bağlanır).
echo  - Klasör yolunda izin sorunu olmadığından emin olun (ör. Program Files yerine Belgeler).
echo  - Gerekirse "node_modules" klasörünü silip yeniden deneyin.
goto :fail

:build_failed
echo.
echo  [HATA] Derleme başarısız oldu. Yukarıdaki hata mesajlarına bakın.
echo  "node_modules" klasörünü silip START_GAME.bat dosyasını yeniden çalıştırmayı deneyin.
goto :fail

:port_busy
echo.
echo  [UYARI] %PORT% numaralı port kullanımda. Oyun zaten açık olabilir.
echo  Tarayıcıda açılıyor: %URL%
echo  Eski sunucuyu kapatmak için STOP_GAME.bat dosyasını çalıştırın.
start "" "%URL%"
goto :fail

:server_failed
echo.
echo  [BİLGİ] Oyun sunucusu kapandı ya da başlatılamadı.
echo  STOP_GAME.bat ile kapattıysanız bu normaldir.
echo  %PORT% portu başka bir program tarafından kullanılıyor olabilir: STOP_GAME.bat ile kapatıp yeniden deneyin.
goto :fail

:fail
echo.
echo  Pencereyi kapatmak için bir tuşa basın...
pause >nul
endlocal
exit /b 1

:end
endlocal
exit /b 0
