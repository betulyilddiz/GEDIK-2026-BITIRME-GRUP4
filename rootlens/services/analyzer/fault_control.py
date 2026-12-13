"""User-triggered native demo flags, verified and restored without deleting data."""
import asyncio
import copy
import logging
import os

import httpx
from fastapi import HTTPException

from study import MANUAL_VARIANTS

LOGGER = logging.getLogger(__name__)


class FaultControl:
    def __init__(self, connection, get_study):
        self.connection = connection
        self.get_study = get_study
        self.lock = asyncio.Lock()

    async def read(self, client):
        base = os.getenv("FEATURE_URL", "http://frontend-proxy:8080/feature").rstrip("/")
        response = await client.get(base + "/api/read")
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or not isinstance(data.get("flags"), dict):
            raise ValueError("Arıza ayarları geçersiz.")
        return data

    async def write_variant(self, client, flag, variant, expected):
        data = await self.read(client)
        definition = data["flags"].get(flag, {})
        if not isinstance(definition, dict) or definition.get("targeting") or variant not in definition.get("variants", {}):
            raise ValueError("Bu arıza ayarı güvenli otomatik değişimi desteklemiyor.")
        if variant != "off" and definition.get("state") != "ENABLED":
            raise ValueError("Arıza sağlayıcısında hedef ayar etkin değil.")
        if definition.get("defaultVariant") != expected:
            raise ValueError("Arıza ayarı başka bir ekrandan değişmiş. Ayarları kontrol edin.")
        updated = copy.deepcopy(data)
        updated["flags"][flag]["defaultVariant"] = variant
        base = os.getenv("FEATURE_URL", "http://frontend-proxy:8080/feature").rstrip("/")
        response = await client.post(base + "/api/write", json={"data": updated})
        response.raise_for_status()
        for _ in range(8):
            verified = await self.read(client)
            if verified["flags"].get(flag, {}).get("defaultVariant") == variant:
                return
            await asyncio.sleep(.15)
        raise ValueError("Arıza değişimi doğrulanamadı. Ölçüm başlatılmadı.")

    def update(self, run_id, state, error=""):
        with self.connection() as db:
            db.execute("UPDATE study_controls SET state=?, last_error=? WHERE run_id=?", (state, error, run_id))

    async def apply(self, run_id, mark):
        async with self.lock:
            run = self.get_study(run_id)
            if not run or run["phase"] != "ready" or run["integrity"]["expired"]:
                raise HTTPException(409, "Güncel normal ölçüm hazır değil. Önce yeni bir normal ölçüm tamamla.")
            result = run.get("result") or {}
            no_fault = run["flag"] is None
            if (not no_fault and not result.get("model", {}).get("services", {}).get(run["service"])) or not result.get("evaluation", {}).get("common_windows"):
                raise HTTPException(422, "Karşılaştırmaya yeterli normal veri yok. Önce veri kontrolünü düzelt.")
            if no_fault:
                # Normal scenario: the "fault" phase is measured with every flag untouched.
                updated = mark(run_id)
                if not updated:
                    raise HTTPException(409, "Deneyin durumu değişti.")
                return updated
            if run["configuration"]["fault_variant"] in MANUAL_VARIANTS:
                raise HTTPException(409, "Bu arıza Astronomy ayarıyla açılmaz. ODEME-YAVASLAT.cmd çalıştır, sonra 'Arızayı elle uyguladım' seç; bitince ODEME-NORMAL.cmd çalıştır.")
            try:
                async with httpx.AsyncClient(timeout=8, trust_env=False) as client:
                    data = await self.read(client)
                    definition = data["flags"].get(run["flag"], {})
                    original = definition.get("defaultVariant")
                    if original != "off" or definition.get("state") != "ENABLED":
                        raise ValueError("Hedef arıza kapalı ve etkinleştirilebilir durumda olmalı. Önce arıza ayarını kontrol et.")
                    variant = run.get("flag_value") or run["configuration"]["fault_variant"]
                    with self.connection() as db:
                        db.execute("INSERT OR REPLACE INTO study_controls VALUES (?, ?, ?, ?, 'pending', '')", (run_id, run["flag"], original, variant))
                    await self.write_variant(client, run["flag"], variant, original)
                    updated = mark(run_id)
                    if not updated:
                        raise ValueError("Deneyin durumu değişti. Arıza geri alınacak.")
                    self.update(run_id, "applied")
            except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as error:
                message = str(error) if isinstance(error, ValueError) else "Astronomy Shop arıza API'sine ulaşılamadı."
                with self.connection() as db:
                    db.execute("UPDATE study_controls SET last_error=? WHERE run_id=?", (message, run_id))
                await self.restore_one(run_id)
                raise HTTPException(502, message) from error
            return self.get_study(run_id)

    async def restore_one(self, run_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM study_controls WHERE run_id=? AND state IN ('applied','pending','retry')", (run_id,)).fetchone()
        if row is None:
            return
        try:
            async with httpx.AsyncClient(timeout=8, trust_env=False) as client:
                data = await self.read(client)
                current = data["flags"].get(row["flag"], {}).get("defaultVariant")
                if current == row["original_variant"]:
                    self.update(run_id, "restored")
                elif current != row["applied_variant"]:
                    self.update(run_id, "conflict", "Arıza ayarı dışarıdan değiştirilmiş. Başka değişikliği ezmemek için otomatik geri alınmadı; feature sayfasında kapat.")
                else:
                    await self.write_variant(client, row["flag"], row["original_variant"], row["applied_variant"])
                    self.update(run_id, "restored")
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            self.update(run_id, "retry", "Test arızası henüz geri alınamadı. API bağlantısı yeniden denenecek; feature sayfasından da kapatabilirsin.")

    async def cleanup(self):
        async with self.lock:
            with self.connection() as db:
                ids = [row[0] for row in db.execute("""SELECT c.run_id FROM study_controls c JOIN study_runs r ON r.id=c.run_id
                    WHERE c.state IN ('pending','applied','retry') AND r.phase != 'fault'""")]
            for run_id in ids:
                await self.restore_one(run_id)

    async def watch(self):
        while True:
            try:
                await self.cleanup()
            except Exception:  # a locked database must never end the restore loop for good
                LOGGER.exception("Arıza geri alma adımı tamamlanamadı")
            await asyncio.sleep(4)
