@echo off
chcp 65001 >nul
echo Kaynaklar ve tanimli anahtarla tek gercek AI istegi kontrol edilir.
docker exec rootlens-analyzer python check_runtime.py --ai %*
if errorlevel 1 echo Kaynak veya AI kontrolu tamamlanamadi. Sonucu inceleyin.
pause
