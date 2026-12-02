"""Per-service novelty detection fitted exclusively on earlier normal windows."""

import warnings
from collections import defaultdict
from dataclasses import dataclass

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.neighbors import LocalOutlierFactor, NearestNeighbors
from sklearn.neural_network import MLPRegressor
from sklearn.svm import OneClassSVM


MODEL_NAME = "OneClassSVM"
# AI models besides the SVM: three in total (OneClassSVM, LocalOutlierFactor, Autoencoder). Same protocol: fitted only on normal windows, boundary calibrated on held-out normal windows.
# Isolation Forest (tree-based isolation) and KNN (mean distance to the nearest normal windows) are the two
# alternative detectors suggested for comparison; they follow exactly the same fitting protocol.
EXTRA_MODELS = ("LocalOutlierFactor", "Autoencoder", "IsolationForest", "KNN")
MIN_MODEL_WINDOWS = 6
MAX_MODEL_WINDOWS = 256
NU = 0.10
FAR_AWAY = 1e6  # standardized coordinate with zero kernel similarity to any window
FLOOR_MARGIN = 0.25


@dataclass
class ServiceModel:
    classifier: OneClassSVM
    names: list
    sources: list
    center: np.ndarray
    scale: np.ndarray
    cutoff: float
    training_windows: int

    def score(self, signals):
        if not all(name in signals for name in self.names):
            return None
        values = np.asarray([signals[name][1] for name in self.names])
        decision = float(self.classifier.decision_function([(values - self.center) / self.scale])[0])
        return float(np.clip(1 + (self.cutoff - decision) / 0.10, 0, 4))

    def describe(self):
        return {"training_windows": self.training_windows, "sources": self.sources, "features": self.names}


def fit_models(windows, extract_signals, *, kind=MODEL_NAME, sources=None, min_sources=2):
    if kind != MODEL_NAME:
        return fit_extra_models(windows, extract_signals, kind, sources, min_sources)
    by_service = defaultdict(list)
    for window in windows:
        by_service[window["service"]].append(extract_signals(window))

    models, only = {}, (set(sources) if sources else None)
    for service, examples in by_service.items():
        if len(examples) < MIN_MODEL_WINDOWS:
            continue
        examples = examples[-MAX_MODEL_WINDOWS:]
        names = sorted(set(examples[0]).intersection(*examples[1:]))
        if only is not None:
            names = [name for name in names if examples[0][name][0] in only]
        model_sources = sorted({examples[0][name][0] for name in names})
        if len(model_sources) < min_sources or not names:
            continue
        values = np.asarray([[example[name][1] for name in names] for example in examples])
        center = np.median(values, axis=0)
        mad = np.median(np.abs(values - center), axis=0)
        floor = np.asarray([examples[0][name][2] for name in names])
        scale = np.maximum.reduce([3 * mad, np.abs(center) * 0.25, floor])
        standardized = (values - center) / scale
        classifier = OneClassSVM(kernel="rbf", nu=NU, gamma=1 / len(names))
        classifier.fit(standardized)
        # The boundary is calibrated only on normal training data. In-sample decisions of a
        # six-point model are optimistic (every new normal window looked anomalous in the
        # real runs), so each normal window is also scored by a model fitted without it.
        in_sample = float(classifier.decision_function(standardized).min())
        relaxed = min(0.0, in_sample, leave_one_out_minimum(standardized, len(names))) - 0.01
        # An RBF decision saturates at -rho for points unlike every normal window. The
        # relaxed boundary must stay above that floor, otherwise a 100% error rate (far
        # away, saturated) could never cross it. Keep at least a quarter of the gap.
        floor = float(classifier.decision_function(np.full((1, len(names)), FAR_AWAY))[0])
        in_cutoff = min(0.0, in_sample) - 0.01
        cutoff = max(relaxed, floor + FLOOR_MARGIN * max(in_cutoff - floor, 0.0), floor + 1e-6)
        models[service] = ServiceModel(classifier, names, model_sources, center, scale, cutoff, len(examples))
    return models


def leave_one_out_minimum(standardized, feature_count):
    decisions = []
    for index in range(len(standardized)):
        rest = np.delete(standardized, index, axis=0)
        model = OneClassSVM(kernel="rbf", nu=NU, gamma=1 / feature_count).fit(rest)
        decisions.append(float(model.decision_function(standardized[index:index + 1])[0]))
    return min(decisions)


class ExtraModel:
    """LocalOutlierFactor / Autoencoder / IsolationForest / KNN behind the same score() interface (score > 1 = anomaly)."""

    def __init__(self, kind, detector, names, sources, center, scale, cutoff, spread, training_windows):
        self.kind, self.detector, self.names, self.sources = kind, detector, names, sources
        self.center, self.scale, self.cutoff, self.spread, self.training_windows = center, scale, cutoff, spread, training_windows

    def score(self, signals):
        if not all(name in signals for name in self.names):
            return None
        values = np.asarray([signals[name][1] for name in self.names])
        normality = _normality(self.kind, self.detector, ((values - self.center) / self.scale)[None, :])[0]
        return float(np.clip(1 + (self.cutoff - normality) / self.spread, 0, 4))

    def describe(self):
        return {"training_windows": self.training_windows, "sources": self.sources, "features": self.names,
                "typical": [float(value) for value in self.center], "scale": [float(value) for value in self.scale],
                "cutoff": self.cutoff, "spread": self.spread}

    def explain(self, signals):
        """Why a window got its score: reconstruction error per feature (Autoencoder) and the score arithmetic."""
        if not all(name in signals for name in self.names):
            return None
        values = np.asarray([signals[name][1] for name in self.names])
        scaled = ((values - self.center) / self.scale)[None, :]
        normality = float(_normality(self.kind, self.detector, scaled)[0])
        features = []
        if self.kind == "Autoencoder":
            error = ((self.detector.predict(scaled) - scaled) ** 2)[0]
            total = float(error.sum())
            features = sorted(({"name": name, "source": signals[name][0], "value": float(value), "typical": float(typical),
                                "scaled": float(z), "error": float(e), "share": float(e / total) if total else 0.0}
                               for name, value, typical, z, e in zip(self.names, values, self.center, scaled[0], error)),
                              key=lambda item: -item["share"])
        return {"model": self.kind, "normality": normality, "cutoff": self.cutoff, "spread": self.spread,
                "score": float(np.clip(1 + (self.cutoff - normality) / self.spread, 0, 4)), "features": features}


class KNNDetector:
    """Distance-based detector: the mean distance to the k nearest normal training windows (higher = more unusual)."""

    def __init__(self, k):
        self.k = k

    def fit(self, rows):
        self.neighbors = NearestNeighbors(n_neighbors=min(self.k, len(rows))).fit(rows)
        return self

    def score_samples(self, rows):
        distances, _ = self.neighbors.kneighbors(rows)
        return -distances.mean(axis=1)


def _build(kind, rows, features):
    if kind == "LocalOutlierFactor":
        return LocalOutlierFactor(n_neighbors=max(1, min(5, len(rows) - 1)), novelty=True).fit(rows)
    if kind == "IsolationForest":
        return IsolationForest(n_estimators=100, random_state=0).fit(rows)
    if kind == "KNN":
        return KNNDetector(max(1, min(5, len(rows) - 1))).fit(rows)
    hidden = max(1, features // 2)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return MLPRegressor(hidden_layer_sizes=(hidden,), solver="lbfgs", max_iter=200, random_state=0).fit(rows, rows)


def _normality(kind, detector, rows):
    """Higher = more normal."""
    if kind == "Autoencoder":
        return -np.mean((detector.predict(rows) - rows) ** 2, axis=1)
    return detector.score_samples(rows)


def _held_out(kind, standardized, folds=3):
    """Scores of normal windows from models that never saw them (contiguous folds)."""
    count = len(standardized)
    folds = min(folds, count)
    edges = np.linspace(0, count, folds + 1).astype(int)
    scores = []
    for index in range(folds):
        test = np.arange(edges[index], edges[index + 1])
        train = np.delete(standardized, test, axis=0)
        if len(train) < 2:
            continue
        scores.extend(_normality(kind, _build(kind, train, standardized.shape[1]), standardized[test]))
    return np.asarray(scores)


def fit_extra_models(windows, extract_signals, kind, sources=None, min_sources=2):
    only = set(sources) if sources else None
    by_service = defaultdict(list)
    for window in windows:
        by_service[window["service"]].append(extract_signals(window))
    models = {}
    for service, examples in by_service.items():
        if len(examples) < MIN_MODEL_WINDOWS:
            continue
        examples = examples[-MAX_MODEL_WINDOWS:]
        names = sorted(set(examples[0]).intersection(*examples[1:]))
        if only is not None:
            names = [name for name in names if examples[0][name][0] in only]
        model_sources = sorted({examples[0][name][0] for name in names})
        if len(model_sources) < min_sources or not names:
            continue
        values = np.asarray([[example[name][1] for name in names] for example in examples])
        center = np.median(values, axis=0)
        mad = np.median(np.abs(values - center), axis=0)
        floor = np.asarray([examples[0][name][2] for name in names])
        scale = np.maximum.reduce([3 * mad, np.abs(center) * 0.25, floor])
        standardized = (values - center) / scale
        held_out = _held_out(kind, standardized)
        if not len(held_out):
            continue
        spread = max(float(held_out.max() - held_out.min()), abs(float(held_out.min())) * 0.1, 1e-6)
        cutoff = float(held_out.min()) - 0.1 * spread
        detector = _build(kind, standardized, len(names))
        models[service] = ExtraModel(kind, detector, names, model_sources, center, scale, cutoff, spread, len(examples))
    return models
