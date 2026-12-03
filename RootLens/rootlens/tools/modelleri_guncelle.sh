#!/usr/bin/env bash
# Re-run the per-source model study (SVM, Random Forest, XGBoost, LSTM, BERT, RoBERTa, trace, hybrid, ensemble)
# on every valid experiment and serve the new results on the dashboard.
#
#   bash rootlens/tools/modelleri_guncelle.sh [work dir]
#
# Needs: the RootLens containers running, and the model venv
# (python -m venv rootlens/tools/.venv-modeller && pip install -r rootlens/tools/requirements-modeller.txt).
# Takes about 20 minutes. Nothing in the database is changed.
set -euo pipefail
cd "$(dirname "$0")/../.."
WORK="${1:-rootlens/tools/.modeller_calisma}"   # also keeps the BERT / RoBERTa embedding caches between runs
mkdir -p "$WORK"

PY=rootlens/tools/.venv-modeller/Scripts/python
[ -x "$PY" ] || PY=rootlens/tools/.venv-modeller/bin/python
[ -x "$PY" ] || { echo "model venv missing: see the header of this script" >&2; exit 1; }

echo "1/3 exporting windows and labels from the analyzer"
docker cp rootlens/tools/model_veri_aktar.py rootlens-analyzer:/app/model_veri_aktar.py
MSYS_NO_PATHCONV=1 docker exec rootlens-analyzer python model_veri_aktar.py /app/data/model_veri.json
MSYS_NO_PATHCONV=1 docker cp rootlens-analyzer:/app/data/model_veri.json "$WORK/model_veri.json"

echo "2/3 training and testing (leave-one-experiment-out)"
PYTHONIOENCODING=utf-8 "$PY" rootlens/tools/model_karsilastirma.py "$WORK/model_veri.json" "$WORK/model_sonuclari.json"

echo "3/3 serving the results"
cp "$WORK/model_sonuclari.json" rootlens/services/analyzer/kaynak_modelleri.json
# The analyzer re-reads the file when it changes; the copy in the repo is used by the next image build.
MSYS_NO_PATHCONV=1 docker cp rootlens/services/analyzer/kaynak_modelleri.json rootlens-analyzer:/app/kaynak_modelleri.json
echo "done: rootlens/services/analyzer/kaynak_modelleri.json"
