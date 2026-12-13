# RootLens ile gerçek telemetri toplama

Bu klasör, resmi OpenTelemetry Astronomy Shop Demo'nun kaynak kodudur. RootLens için test edilen gerçek mikroservis sistemidir.

Windows'ta proje kökündeki `BASLAT.cmd` her şeyi doğru sırayla başlatır. Elle çalıştırmak için bu klasörde:

```bash
docker compose --env-file compose.demo.env -f compose.yaml -f compose.full.yaml -f compose.observability.yaml up -d --no-build --pull missing
docker compose --env-file ../.env -f compose.rootlens.yaml up -d --build
```

- `compose.full.yaml`: Kafka, accounting ve fraud-detection. `compose.observability.yaml` her zaman en sonda olmalı (otel-collector komutunu son dosya belirler).
- `compose.agent.yaml` (AI ajanı/sohbet botu) LLM erişimi istediği için açılmaz.
- Yük: `compose.demo.env` içinde `LOCUST_USERS=20`, tarayıcı simülasyonu kapalı.

Adresler: RootLens http://localhost:5173 · Mağaza http://localhost:8080 · Arıza ayarları http://localhost:8080/feature · Analyzer API http://localhost:8002/docs
