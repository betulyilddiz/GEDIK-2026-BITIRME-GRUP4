FROM python:3.12-slim AS app
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
COPY week5.py .
COPY week6.py .
COPY week7.py .
COPY analysis.py .
COPY evidence.py .
COPY late_arrivals.py .
COPY logbrowser.py .
COPY log_archive.py .
COPY experiment_queue.py .
COPY telemetry.py .
COPY novelty.py .
COPY assistant.py .
COPY study.py .
COPY fault_control.py .
COPY diagnostics.py .
COPY report_studies.py .
COPY check_runtime.py .
COPY kaynak_modelleri.json .
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8002"]

FROM app AS test
RUN pip install --no-cache-dir pytest==8.3.5
COPY test_*.py ./
COPY preview.py ./
CMD ["python", "-m", "pytest", "-q"]

FROM app AS runtime
