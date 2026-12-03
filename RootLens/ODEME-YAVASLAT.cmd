@echo off
setlocal
rem Odeme (payment) konteynerinden cikan her pakete gercek ag gecikmesi ekler (Linux tc netem).
rem Kullanim: ODEME-YAVASLAT.cmd [milisaniye]   (varsayilan 500)
set "DELAY=%~1"
if "%DELAY%"=="" set "DELAY=500"
docker image inspect rootlens-netem >nul 2>nul || docker build -q -t rootlens-netem -f "%~dp0rootlens\netem.Dockerfile" "%~dp0rootlens"
if errorlevel 1 goto failed
docker run --rm --network container:payment --cap-add NET_ADMIN rootlens-netem sh -c "tc qdisc replace dev eth0 root netem delay %DELAY%ms && tc qdisc show dev eth0"
if errorlevel 1 goto failed
echo Odeme gecikmesi etkin: %DELAY% ms. RootLens'te "Gecikmeyi uyguladim" dugmesine bas.
echo Deney bitince ODEME-NORMAL.cmd calistir.
exit /b 0
:failed
echo Gecikme uygulanamadi. Docker ve payment konteynerini kontrol et.
exit /b 1
