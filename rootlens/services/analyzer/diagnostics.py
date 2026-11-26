"""Read-only live checks; source availability is separate from target coverage."""
import asyncio
import json
from collections import Counter
from datetime import datetime, timedelta, timezone

import httpx

from week5 import fetch_snapshot
from week6 import normalize_service
from study import SCENARIOS


async def check_system(cfg, feature_url, *, service="payment"):
    end = datetime.now(timezone.utc).replace(second=0, microsecond=0) - timedelta(minutes=1)
    start = end - timedelta(minutes=1)

    async def telemetry():
        try:
            snapshot = await asyncio.wait_for(fetch_snapshot(cfg, window=(start, end), trace_service=SCENARIOS[service][1]), timeout=50)
            counts = {}
            for source in ("Prometheus", "OpenSearch", "Jaeger"):
                counts[source] = dict(Counter(normalize_service(row["service"]) for row in snapshot["samples"] if row["source"] == source))
            return {"status": snapshot["sources"], "service_samples": counts,
                    "issues": snapshot["issues"], "sample_limits_reached": snapshot["sample_limits_reached"]}
        except (TimeoutError, httpx.HTTPError, ValueError) as error:
            return {"status": {}, "service_samples": {}, "issues": ["Canlı veri kontrolü tamamlanamadı: " + type(error).__name__], "sample_limits_reached": []}

    async def flags():
        try:
            async with httpx.AsyncClient(timeout=8, trust_env=False) as client:
                response = await client.get(feature_url.rstrip("/") + "/api/read")
                response.raise_for_status()
                definitions = response.json()["flags"]
                active = []
                for name, flag in definitions.items():
                    variant = flag.get("defaultVariant")
                    value = flag.get("variants", {}).get(variant)
                    if value and flag.get("state") == "ENABLED":
                        active.append({"flag": name, "variant": variant})
                return {"reachable": True, "active_flags": active,
                        "note": "Ayar dosyası okundu. Zamanlayıcı veya hedefleme kuralları ayrıca trafik davranışını etkileyebilir."}
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            return {"reachable": False, "active_flags": [], "note": "Arıza ayarları okunamadı. Normal ölçümden önce feature sayfasını kontrol edin."}

    measured, controls = await asyncio.gather(telemetry(), flags())
    # Traces were queried for this scenario's workflow only, so coverage is reported for
    # the selected target alone; other targets need their own check.
    # The normal scenario watches the same checkout workflow; payment is its key service.
    focus = "payment" if service == "normal" else service
    missing = [source for source in ("Prometheus", "OpenSearch", "Jaeger") if not measured["service_samples"].get(source, {}).get(focus)]
    targets = {service: {"missing_sources": missing, "all_sources_observed": not missing}}
    return {"checked_at": datetime.now(timezone.utc).isoformat(), "window_start": start.isoformat(),
            "window_end": end.isoformat(), "telemetry": measured, "features": controls, "targets": targets,
            "meaning": "Bu kontrol bir dakikada hedef servise ait ölçüm var mı sorusunu yanıtlar; model eğitimi veya deney başarısı değildir."}
