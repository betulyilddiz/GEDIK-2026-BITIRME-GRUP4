// Ek deneyler (makale): hibrit yaklaşım ve çağrı grafiği özelliklerinin çıkarılması. Üretici: rootlens/tools/ek_arayuz_verisi.py
// Aynı protokol: deney dışarıda bırakma, alarm eşiği yalnız eğitim deneylerinden. Hibrit için kök neden sıralaması ölçülmedi.
export const ekDeneyler = {
  "runs": 37,
  "hybrid": [
    {
      "key": "rf",
      "label": "Random Forest",
      "tp": 84,
      "fp": 8,
      "fn": 27,
      "tn": 513,
      "recall": 0.7567567567567568,
      "precision": 0.9130434782608695,
      "f1": 0.8275862068965517,
      "far": 0.015355086372360844
    },
    {
      "key": "rf_hib",
      "label": "Random Forest + denetimsiz puan",
      "tp": 87,
      "fp": 7,
      "fn": 24,
      "tn": 514,
      "recall": 0.7837837837837838,
      "precision": 0.925531914893617,
      "f1": 0.848780487804878,
      "far": 0.013435700575815739
    },
    {
      "key": "xgb",
      "label": "XGBoost",
      "tp": 83,
      "fp": 15,
      "fn": 28,
      "tn": 506,
      "recall": 0.7477477477477478,
      "precision": 0.8469387755102041,
      "f1": 0.7942583732057417,
      "far": 0.028790786948176585
    },
    {
      "key": "xgb_hib",
      "label": "XGBoost + denetimsiz puan",
      "tp": 90,
      "fp": 11,
      "fn": 21,
      "tn": 510,
      "recall": 0.8108108108108109,
      "precision": 0.8910891089108911,
      "f1": 0.8490566037735849,
      "far": 0.02111324376199616
    },
    {
      "key": "ens",
      "label": "Ensemble",
      "tp": 90,
      "fp": 12,
      "fn": 21,
      "tn": 509,
      "recall": 0.8108108108108109,
      "precision": 0.8823529411764706,
      "f1": 0.8450704225352113,
      "far": 0.023032629558541268
    },
    {
      "key": "stack",
      "label": "Ensemble (öğrenen ağırlık, stacking)",
      "tp": 89,
      "fp": 13,
      "fn": 22,
      "tn": 508,
      "recall": 0.8018018018018018,
      "precision": 0.8725490196078431,
      "f1": 0.8356807511737089,
      "far": 0.02495201535508637
    },
    {
      "key": "ens_hib",
      "label": "Hibrit Ensemble",
      "tp": 93,
      "fp": 9,
      "fn": 18,
      "tn": 512,
      "recall": 0.8378378378378378,
      "precision": 0.9117647058823529,
      "f1": 0.8732394366197183,
      "far": 0.01727447216890595
    }
  ],
  "hybridVsEnsemble": {
    "f1": {
      "mean": 0.028125106444453877,
      "ci": [
        -0.008597787760227904,
        0.0701566951566952
      ],
      "share_positive": 0.9212
    },
    "recall": {
      "mean": 0.026820720720720722,
      "ci": [
        -0.018018018018018056,
        0.08108108108108114
      ],
      "share_positive": 0.801
    },
    "hybridF1Ci": [
      0.8059701492537313,
      0.9308755760368663
    ]
  },
  "graph": {
    "f1": {
      "with": 0.8450704225352113,
      "without": 0.8529411764705882,
      "diff": {
        "mean": -0.007439716191859219,
        "ci": [
          -0.034806747811232164,
          0.022485726833552877
        ],
        "share_positive": 0.2906
      }
    },
    "top1": {
      "with": 0.8558558558558559,
      "without": 0.8198198198198198,
      "diff": {
        "mean": 0.035796396396396396,
        "ci": [
          0.009009009009009028,
          0.07207207207207211
        ],
        "share_positive": 0.9859
      }
    },
    "top3": {
      "with": 0.963963963963964,
      "without": 0.918918918918919,
      "diff": {
        "mean": 0.04496846846846846,
        "ci": [
          0.009009009009009028,
          0.08108108108108114
        ],
        "share_positive": 0.9959
      }
    }
  },
  "overall": {
    "tp": 93,
    "fp": 9,
    "fn": 18,
    "tn": 512,
    "precision": 0.9117647058823529,
    "recall": 0.8378378378378378,
    "f1": 0.8732394366197183,
    "false_alarm_rate": 0.01727447216890595,
    "accuracy": 0.9572784810126582,
    "top1": null,
    "top3": null,
    "root_minutes": null,
    "detection_eligible_runs": 37,
    "detected_runs": 34,
    "median_detection_seconds": 229.175
  },
  "conditions": {
    "ad / highcpu / normal": {
      "tp": 11,
      "fp": 0,
      "fn": 1,
      "tn": 42,
      "precision": 1.0,
      "recall": 0.9166666666666666,
      "f1": 0.9565217391304348,
      "false_alarm_rate": 0.0,
      "accuracy": 0.9814814814814815,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 4,
      "detected_runs": 4,
      "median_detection_seconds": 232.025
    },
    "ad / on / normal": {
      "tp": 5,
      "fp": 0,
      "fn": 1,
      "tn": 14,
      "precision": 1.0,
      "recall": 0.8333333333333334,
      "f1": 0.9090909090909091,
      "false_alarm_rate": 0.0,
      "accuracy": 0.95,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 2,
      "detected_runs": 2,
      "median_detection_seconds": 262.29
    },
    "cart / 25% / normal": {
      "tp": 0,
      "fp": 0,
      "fn": 3,
      "tn": 15,
      "precision": null,
      "recall": 0.0,
      "f1": 0.0,
      "false_alarm_rate": 0.0,
      "accuracy": 0.8333333333333334,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 1,
      "detected_runs": 0,
      "median_detection_seconds": null
    },
    "cart / 50% / normal": {
      "tp": 0,
      "fp": 1,
      "fn": 6,
      "tn": 29,
      "precision": 0.0,
      "recall": 0.0,
      "f1": 0.0,
      "false_alarm_rate": 0.03333333333333333,
      "accuracy": 0.8055555555555556,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 2,
      "detected_runs": 0,
      "median_detection_seconds": null
    },
    "payment / 100% / high": {
      "tp": 3,
      "fp": 0,
      "fn": 0,
      "tn": 15,
      "precision": 1.0,
      "recall": 1.0,
      "f1": 1.0,
      "false_alarm_rate": 0.0,
      "accuracy": 1.0,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 1,
      "detected_runs": 1,
      "median_detection_seconds": 226.51
    },
    "payment / 100% / normal": {
      "tp": 15,
      "fp": 2,
      "fn": 0,
      "tn": 73,
      "precision": 0.8823529411764706,
      "recall": 1.0,
      "f1": 0.9375,
      "false_alarm_rate": 0.02666666666666667,
      "accuracy": 0.9777777777777777,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 5,
      "detected_runs": 5,
      "median_detection_seconds": 225.98
    },
    "payment / 25% / normal": {
      "tp": 15,
      "fp": 0,
      "fn": 0,
      "tn": 75,
      "precision": 1.0,
      "recall": 1.0,
      "f1": 1.0,
      "false_alarm_rate": 0.0,
      "accuracy": 1.0,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 5,
      "detected_runs": 5,
      "median_detection_seconds": 227.09
    },
    "payment / 50% / normal": {
      "tp": 6,
      "fp": 0,
      "fn": 0,
      "tn": 30,
      "precision": 1.0,
      "recall": 1.0,
      "f1": 1.0,
      "false_alarm_rate": 0.0,
      "accuracy": 1.0,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 2,
      "detected_runs": 2,
      "median_detection_seconds": 219.76999999999998
    },
    "payment / latency / normal": {
      "tp": 9,
      "fp": 2,
      "fn": 0,
      "tn": 43,
      "precision": 0.8181818181818182,
      "recall": 1.0,
      "f1": 0.9,
      "false_alarm_rate": 0.044444444444444446,
      "accuracy": 0.9629629629629629,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 3,
      "detected_runs": 3,
      "median_detection_seconds": 227.34
    },
    "payment / unreachable / normal": {
      "tp": 15,
      "fp": 1,
      "fn": 0,
      "tn": 74,
      "precision": 0.9375,
      "recall": 1.0,
      "f1": 0.967741935483871,
      "false_alarm_rate": 0.013333333333333334,
      "accuracy": 0.9888888888888889,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 5,
      "detected_runs": 5,
      "median_detection_seconds": 228.37
    },
    "shipping / 10sec / normal": {
      "tp": 5,
      "fp": 1,
      "fn": 1,
      "tn": 29,
      "precision": 0.8333333333333334,
      "recall": 0.8333333333333334,
      "f1": 0.8333333333333334,
      "false_alarm_rate": 0.03333333333333333,
      "accuracy": 0.9444444444444444,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 2,
      "detected_runs": 2,
      "median_detection_seconds": 252.55
    },
    "shipping / 5sec / normal": {
      "tp": 9,
      "fp": 2,
      "fn": 6,
      "tn": 73,
      "precision": 0.8181818181818182,
      "recall": 0.6,
      "f1": 0.6923076923076923,
      "false_alarm_rate": 0.02666666666666667,
      "accuracy": 0.9111111111111111,
      "top1": null,
      "top3": null,
      "root_minutes": null,
      "detection_eligible_runs": 5,
      "detected_runs": 5,
      "median_detection_seconds": 283.41
    }
  },
  "sourceCell": {
    "tp": 93,
    "fp": 9,
    "fn": 18,
    "tn": 512
  },
  "sourceCells": {
    "Hepsi": {
      "tp": 93,
      "fp": 9,
      "fn": 18,
      "tn": 512
    },
    "Metrik": {
      "tp": 68,
      "fp": 13,
      "fn": 43,
      "tn": 508
    },
    "Log": {
      "tp": 47,
      "fp": 2,
      "fn": 13,
      "tn": 250
    },
    "Trace": {
      "tp": 74,
      "fp": 23,
      "fn": 37,
      "tn": 325
    }
  }
};
