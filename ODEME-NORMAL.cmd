@echo off
rem ODEME-YAVASLAT.cmd ile eklenen ag gecikmesini kaldirir.
docker run --rm --network container:payment --cap-add NET_ADMIN rootlens-netem sh -c "tc qdisc del dev eth0 root 2>/dev/null; tc qdisc show dev eth0"
echo Odeme gecikmesi kaldirildi.
