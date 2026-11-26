"""Order service of the local laboratory.

Started by analyzer/lab_service.py, which wraps it with the fault switch and sends each
measured request to RootLens (/lab/telemetry). It calls the payment service over HTTP.
"""
import os
import time
import uuid

import httpx
from fastapi import FastAPI, HTTPException, Request

app = FastAPI(title="Order Service")
payment_url = os.getenv("PAYMENT_URL", "http://localhost:8001")


@app.get("/health")
def health():
    return {"service": "order", "status": "up"}


@app.post("/orders")
async def create_order(request: Request):
    started = time.perf_counter()
    trace_id = uuid.uuid4().hex[:12]
    traceparent = getattr(request.state, "traceparent", None)
    headers = {"traceparent": traceparent} if traceparent else None
    try:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
            response = await client.post(f"{payment_url}/pay", headers=headers)
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Ödeme servisi zaman aşımına uğradı.")
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Ödeme servisine erişilemedi.")
    if response.status_code >= 500:
        raise HTTPException(status_code=502, detail="Ödeme servisi kullanılamıyor.")
    latency_ms = round((time.perf_counter() - started) * 1000, 2)
    return {"order_status": "created", "payment": response.json(), "latency_ms": latency_ms, "trace_id": trace_id}
