"""Pool completed Astronomy Shop exports on identical evaluation windows."""

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median

from analysis import ABLATION_METHODS, METHODS, RANKING_METHODS, SOURCES, evaluate

SCHEMA = "rootlens-astronomy-study-v1"
PROTOCOL = "control_all_services_normal_fault_target_only_v2"
TIMING_FIELDS = ("window_seconds", "ingestion_grace_seconds", "washout_seconds")


def load_studies(paths):
    runs = {}
    for path in paths:
        try:
            with path.open(encoding="utf-8") as handle:
                archive = json.load(handle)
            if archive.get("schema") != SCHEMA or archive.get("label_protocol") != PROTOCOL:
                raise ValueError("Astronomy Shop deney arşivi bekleniyor.")
            run = archive["run"]
            if run["phase"] != "complete" or not run["result"]:
                raise ValueError("Yalnızca tamamlanmış deneyler kabul edilir.")
            run_id = run["id"]
            if run_id in runs and runs[run_id] != run:
                raise ValueError(f"Aynı deney kimliğine ait farklı sonuçlar var ({run_id}).")
            runs[run_id] = run
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            raise ValueError(f"{path}: {error}") from error
    return list(runs.values())


def coverage(run, *, target=False):
    counts = {source: Counter() for source in SOURCES}
    for window in run["windows"]:
        stage = window["stage"]
        collection = window["collection"] or {}
        for source in SOURCES:
            if collection.get("target_counts" if target else "counts", {}).get(source, 0):
                counts[source][stage] += 1
    return {source: dict(counts[source]) for source in SOURCES}


def compare_runs(runs, methods, *, all_sources=False):
    """Pool runs on windows every method could score. all_sources: ablation cohort (M, L and T all measured)."""
    windows, buckets, delays = [], [], defaultdict(list)
    measured_fault_runs = 0
    planned_control_services = 0
    planned = Counter()
    for run in runs:
        planned.update(window["stage"] for window in run["windows"])
        result = run["result"]
        # Same protocol as the run screen: every service is labelled normal in the control
        # window; in fault windows only the operator's target carries a label.
        labeled = [window for window in result["windows"] if window["expected"]
                   and (not all_sources or all(window["scores"].get(source) is not None for source in SOURCES))]
        target_windows = [window for window in labeled if window["service"] == run["service"]]
        windows.extend(labeled)
        planned_control_services += max(sum(window["stage"] == "control" for window in run["windows"]),
                                        sum(window["expected"] == "normal" for window in labeled))
        fault_by_time = {
            window["window_start"]: window for window in target_windows if window["expected"] == "anomaly"
        }
        buckets.extend(
            {**bucket, "assessed": {method: bool(bucket["assessed"].get(method)) and fault["scores"].get(method) is not None
                                    for method in methods}}
            for bucket in result["time_buckets"]
            if bucket["expected_root"] == run["service"] and (fault := fault_by_time.get(bucket["window_start"]))
        )

        # Compare timings only when every planned fault window was scorable by
        # every method. Methods that missed the fault stay in the denominator.
        complete_fault = sum(window["stage"] == "fault" for window in run["windows"])
        if (complete_fault and len(fault_by_time) == complete_fault
                and all(window["scores"].get(method) is not None for window in fault_by_time.values() for method in methods)):
            measured_fault_runs += 1
            for method in methods:
                if (seconds := run["detection_seconds"].get(method)) is not None:
                    delays[method].append(seconds)

    result = evaluate(windows, buckets, methods=methods)
    scored = Counter(window["expected"] for window in windows
                     if all(window["scores"].get(method) is not None for method in methods))
    result["planned_labeled_windows"] = planned_control_services + planned["fault"]
    result["planned_root_windows"] = planned["fault"]
    result["common_control_windows"] = scored["normal"]
    result["common_fault_windows"] = scored["anomaly"]
    result["runs"] = len(runs)
    result["run_ids"] = [run["id"] for run in runs]
    for method, metrics in result["methods"].items():
        metrics["detection_eligible_runs"] = measured_fault_runs
        metrics["detected_runs"] = len(delays[method])
        metrics["median_detection_seconds"] = median(delays[method]) if delays[method] else None
    return result


def build_report(runs):
    if not runs:
        raise ValueError("Rapor için en az bir tamamlanmış deney gerekiyor.")
    if any((run.get("late_arrivals") or {}).get("state") in ("pending", "partial") for run in runs):
        raise ValueError("Geç trace kontrolü bekleyen veya eksik deney rapora alınamaz.")
    services = defaultdict(list)
    timing = {field: runs[0][field] for field in TIMING_FIELDS}
    policies = {(window["collection"] or {}).get("policy", "legacy")
                for run in runs for window in run["windows"]}
    if len(policies) != 1:
        raise ValueError("Veri toplama politikası farklı deneyleri ayrı raporlayın.")
    for run in runs:
        if any(run[field] != value for field, value in timing.items()):
            raise ValueError("Pencere veya bekleme ayarları farklı deneyleri ayrı raporlayın.")
        services[run["service"]].append(run)
    return {
        "schema": "rootlens-astronomy-study-summary-v1",
        "label_protocol": PROTOCOL,
        "timing": timing,
        "collection_policy": next(iter(policies)),
        "detection_time_origin": "fault_operator_confirmation",
        "runs": [{"id": run["id"], "service": run["service"], "fault_marked_at": run["fault_marked_at"],
                  "configuration": run.get("configuration", {}),
                  "analysis_version": (run.get("result") or {}).get("analysis_version"),
                  "analysis_ms": ((run.get("result") or {}).get("timing_ms") or {}).get("total_ms"),
                  "coverage_windows": coverage(run), "target_coverage_windows": coverage(run, target=True)} for run in runs],
        "conditions": {
            condition: {"baseline_and_fused": compare_runs(group, METHODS),
                        "including_one_class_svm": compare_runs(group, RANKING_METHODS),
                        "ablation_all_sources": compare_runs(group, ABLATION_METHODS, all_sources=True)}
            for condition, group in sorted(group_conditions(runs).items())
        },
        "comparisons": {
            name: {"baseline_and_fused": compare_runs(group, METHODS),
                   "including_one_class_svm": compare_runs(group, RANKING_METHODS),
                   "ablation_all_sources": compare_runs(group, ABLATION_METHODS, all_sources=True)}
            for name, group in [("all", runs), *sorted(services.items())]
        },
    }


def group_conditions(runs):
    groups = defaultdict(list)
    for run in runs:
        cfg = run.get("configuration", {})
        groups[f"{run['service']} / {cfg.get('fault_variant', '100%')} / {cfg.get('load_profile', 'normal')}"] .append(run)
    return groups


def write_csv(path, report):
    with path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = None
        for scenario, cohorts in {**report["comparisons"], **report.get("conditions", {})}.items():
            for cohort, result in cohorts.items():
                for method, metrics in result["methods"].items():
                    row = {
                        "scenario": scenario, "cohort": cohort, "method": method,
                        "runs": result["runs"], "planned_labeled_windows": result["planned_labeled_windows"],
                        "common_labeled_windows": result["common_windows"],
                        "common_control_windows": result["common_control_windows"],
                        "common_fault_windows": result["common_fault_windows"],
                        "planned_root_windows": result["planned_root_windows"],
                        "common_root_windows": result["common_root_windows"],
                        **metrics,
                    }
                    if writer is None:
                        writer = csv.DictWriter(handle, fieldnames=list(row))
                        writer.writeheader()
                    writer.writerow(row)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", nargs="+", type=Path, metavar="rootlens-EXPERIMENT.json")
    parser.add_argument("--csv", type=Path, help="Yöntem karşılaştırmasını bu CSV dosyasına yaz.")
    args = parser.parse_args(argv)
    try:
        report = build_report(load_studies(args.archives))
        if args.csv:
            write_csv(args.csv, report)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
    json.dump(report, sys.stdout, ensure_ascii=False, indent=2, allow_nan=False)
    print()


if __name__ == "__main__":
    main()
