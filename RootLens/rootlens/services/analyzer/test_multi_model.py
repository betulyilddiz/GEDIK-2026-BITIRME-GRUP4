
import pytest

from novelty import EXTRA_MODELS, MODEL_NAME, fit_models


def window(service, rate, errors):
    return {"service": service, "rate": rate, "errors": errors}


def signals(item):
    return {"İstek hızı": ("Prometheus", item["rate"], 0.1), "Hata hızı": ("Prometheus", item["errors"], 0.05),
            "Hatalı log oranı": ("OpenSearch", item["errors"], 0.05)}


NORMAL = [window("payment", 1.0 + 0.02 * i, 0.0) for i in range(8)]


@pytest.mark.parametrize("kind", [MODEL_NAME, *EXTRA_MODELS])
def test_every_model_flags_a_clear_fault_and_keeps_normal_quiet(kind):
    models = fit_models(NORMAL, signals, kind=kind)
    model = models["payment"]
    assert model.score(signals(window("payment", 1.05, 0.0))) <= 1
    assert model.score(signals(window("payment", 0.1, 0.9))) > 1


@pytest.mark.parametrize("kind", EXTRA_MODELS)
def test_source_subset_uses_only_that_source(kind):
    model = fit_models(NORMAL, signals, kind=kind, sources={"OpenSearch"}, min_sources=1)["payment"]
    assert model.sources == ["OpenSearch"]
    assert model.names == ["Hatalı log oranı"]


