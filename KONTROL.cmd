@echo off
chcp 65001 >nul
echo RootLens ve gercek veri kaynaklari kontrol ediliyor. Ariza ayarlari degistirilmez.
docker exec rootlens-analyzer python check_runtime.py %*
if errorlevel 1 echo Kontrol gecmedi. Yukaridaki eksik kaynaklari inceleyin.
pause
