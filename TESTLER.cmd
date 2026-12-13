@echo off
setlocal
pushd "%~dp0"
echo Muhendislik testleri calisiyor. Canli verileriniz degistirilmez.
echo Bunlar gercek Astronomy arastirma deneylerinin yerine gecmez.
docker info >nul 2>nul
if errorlevel 1 goto failed
docker build --target test -t rootlens-analyzer-tests rootlens/services/analyzer
if errorlevel 1 goto failed
docker run --rm --network none rootlens-analyzer-tests
if errorlevel 1 goto failed
docker build --target verify -t rootlens-ui-check rootlens/frontend
if errorlevel 1 goto failed
echo Analiz testleri ve iki arayuz derlemesi gecti.
popd
pause
exit /b 0
:failed
echo Test veya Docker hazirligi tamamlanamadi. Yukaridaki hatayi inceleyin.
popd
pause
exit /b 1
