"""Per-service novelty detection fitted exclusively on earlier normal windows."""

from collections import defaultdict
from dataclasses import dataclass

import numpy as np
from sklearn.svm import OneClassSVM


MODEL_NAME = "OneClassSVM"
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


def fit_models(windows, extract_signals):
    by_service = defaultdict(list)
    for window in windows:
        by_service[window["service"]].append(extract_signals(window))

    models = {}
    for service, examples in by_service.items():
        if len(examples) < MIN_MODEL_WINDOWS:
            continue
        examples = examples[-MAX_MODEL_WINDOWS:]
        names = sorted(set(examples[0]).intersection(*examples[1:]))
        sources = sorted({examples[0][name][0] for name in names})
        if len(sources) < 2:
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
        models[service] = ServiceModel(classifier, names, sources, center, scale, cutoff, len(examples))
    return models


def leave_one_out_minimum(standardized, feature_count):
    decisions = []
    for index in range(len(standardized)):
        rest = np.delete(standardized, index, axis=0)
        model = OneClassSVM(kernel="rbf", nu=NU, gamma=1 / feature_count).fit(rest)
        decisions.append(float(model.decision_function(standardized[index:index + 1])[0]))
    return min(decisions)
