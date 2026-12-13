@echo off
setlocal
pushd "%~dp0..\astronomy-shop"
docker info >nul 2>nul
if errorlevel 1 (
    echo Docker Desktop'u acin ve Docker basladiktan sonra tekrar deneyin.
    goto failed
)
set "ROOTLENS_COMPOSE_ENV=compose.demo.env"
if exist ".env" set "ROOTLENS_COMPOSE_ENV=.env"
rem compose.full.yaml (Kafka, accounting, fraud-detection) must come BEFORE compose.observability.yaml:
rem the last file's otel-collector command wins and only the observability one keeps all exporters.
docker compose --env-file "%ROOTLENS_COMPOSE_ENV%" -f compose.yaml -f compose.full.yaml -f compose.observability.yaml up -d --no-build --pull missing
if errorlevel 1 goto failed
set "ROOTLENS_BUILD_FLAG=--build"
if "%ROOTLENS_SKIP_BUILD%"=="1" set "ROOTLENS_BUILD_FLAG=--no-build"
if exist "..\.env" (
    docker compose --env-file "..\.env" -f compose.rootlens.yaml up -d %ROOTLENS_BUILD_FLAG% --wait --wait-timeout 180
) else (
    docker compose -f compose.rootlens.yaml up -d %ROOTLENS_BUILD_FLAG% --wait --wait-timeout 180
)
if errorlevel 1 goto failed
echo RootLens http://localhost:5173
echo Astronomy Shop http://localhost:8080
echo Odeme ariza ayarlari http://localhost:8080/feature
popd
pause
exit /b 0

:failed
echo Canli Astronomy Shop baslatilamadi. Yukaridaki hatayi kontrol edin.
popd
pause
exit /b 1
