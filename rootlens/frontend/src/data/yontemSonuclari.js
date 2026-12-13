// SVM, Random Forest, XGBoost, LSTM and Ensemble on each data type: TP / FP / FN / TN of every experiment pooled.
// Source: rootlens/services/analyzer/kaynak_modelleri.json of the model study of 3 Dec 2026 (created_at 2026-12-03T17:25:22,
// branch yedek-03-12-aksam), made by rootlens/tools/model_karsilastirma.py: 37 valid experiments, leave-one-experiment-out
// (each experiment scored by models that never saw it; the alarm threshold chosen only from the training experiments).
// Log: the 20 experiments with stored log text (messages turned into BERT vectors). Ensemble: mean of the four scores.
// Re-run on 4 Dec 2026 (rootlens/tools/.modeller_calisma/model_sonuclari_genis.json, created_at 2026-12-04T12:21:41)
// with RoBERTa, LightGBM, CatBoost and a six-method ensemble added: all 40 cells below came out identical.
// RoBERTa instead of BERT (mean log F1 80.5 vs 83.8 over these five methods) and the six-method ensemble
// (all sources F1 84.0 vs 84.5) did not beat what is shown, so the table keeps them.
export const studyRuns = 37;
export const studyTextRuns = 20;
export const methodRows = {
  "svm": {
    "Metrik": {
      "tp": 73,
      "fp": 44,
      "fn": 38,
      "tn": 477
    },
    "Log": {
      "tp": 49,
      "fp": 15,
      "fn": 11,
      "tn": 237
    },
    "Trace": {
      "tp": 80,
      "fp": 140,
      "fn": 31,
      "tn": 208
    },
    "Hepsi": {
      "tp": 97,
      "fp": 71,
      "fn": 14,
      "tn": 450
    }
  },
  "rf": {
    "Metrik": {
      "tp": 61,
      "fp": 16,
      "fn": 50,
      "tn": 505
    },
    "Log": {
      "tp": 48,
      "fp": 2,
      "fn": 12,
      "tn": 250
    },
    "Trace": {
      "tp": 71,
      "fp": 20,
      "fn": 40,
      "tn": 328
    },
    "Hepsi": {
      "tp": 84,
      "fp": 8,
      "fn": 27,
      "tn": 513
    }
  },
  "xgb": {
    "Metrik": {
      "tp": 66,
      "fp": 15,
      "fn": 45,
      "tn": 506
    },
    "Log": {
      "tp": 47,
      "fp": 4,
      "fn": 13,
      "tn": 248
    },
    "Trace": {
      "tp": 66,
      "fp": 10,
      "fn": 45,
      "tn": 338
    },
    "Hepsi": {
      "tp": 83,
      "fp": 15,
      "fn": 28,
      "tn": 506
    }
  },
  "lstm": {
    "Metrik": {
      "tp": 64,
      "fp": 21,
      "fn": 47,
      "tn": 500
    },
    "Log": {
      "tp": 45,
      "fp": 5,
      "fn": 15,
      "tn": 247
    },
    "Trace": {
      "tp": 67,
      "fp": 29,
      "fn": 44,
      "tn": 319
    },
    "Hepsi": {
      "tp": 87,
      "fp": 26,
      "fn": 24,
      "tn": 495
    }
  },
  "ens": {
    "Metrik": {
      "tp": 68,
      "fp": 15,
      "fn": 43,
      "tn": 506
    },
    "Log": {
      "tp": 47,
      "fp": 2,
      "fn": 13,
      "tn": 250
    },
    "Trace": {
      "tp": 75,
      "fp": 23,
      "fn": 36,
      "tn": 325
    },
    "Hepsi": {
      "tp": 90,
      "fp": 12,
      "fn": 21,
      "tn": 509
    }
  }
};

