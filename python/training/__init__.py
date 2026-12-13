"""Entrenamiento de una cabeza de clasificación sobre XLM-RoBERTa."""

from dataclasses import asdict
from hashlib import sha256
import json
from pathlib import Path

from python.dataset import SPLITS, Sample
from python.evaluation import evaluate_system
from python.inference import encode_pairs


def train_verifier(samples: list[Sample], model_dir: Path, output: Path) -> dict:
    """Entrena la cabeza en train y registra validación y prueba por documento."""
    from sklearn.linear_model import LogisticRegression

    threshold = 0.65
    min_margin = 0.15
    fingerprint = sha256(json.dumps([asdict(sample) for sample in samples], sort_keys=True,
                                    ensure_ascii=False).encode("utf-8")).hexdigest()
    revision = (model_dir / "revision.txt").read_text(encoding="utf-8").strip()
    features = encode_pairs(model_dir, [(sample.evidence, sample.claim) for sample in samples])
    rows = {split: [i for i, sample in enumerate(samples) if sample.split == split] for split in SPLITS}
    labels = [sample.label for sample in samples]
    model = LogisticRegression(C=5.0, max_iter=2000)
    model.fit(features[rows["train"]], [labels[index] for index in rows["train"]])

    artifact = {"encoder_revision": revision, "dataset_sha256": fingerprint,
                "labels": model.classes_.tolist(), "weights": model.coef_.tolist(),
                "intercept": model.intercept_.tolist(), "threshold": threshold, "min_margin": min_margin}
    report = {"encoder_revision": revision, "dataset_sha256": fingerprint,
              "documents": {split: len({samples[i].source_url for i in rows[split]}) for split in SPLITS},
              "examples": {split: len(rows[split]) for split in SPLITS},
              "threshold": threshold, "min_margin": min_margin}
    for split in ("validation", "test"):
        indexes = rows[split]
        report[split] = evaluate_system(model.classes_, [labels[i] for i in indexes],
                                        model.predict_proba(features[indexes]), threshold, min_margin)

    output.mkdir(parents=True, exist_ok=True)
    (output / "classifier.json").write_text(json.dumps(artifact), encoding="utf-8")
    (output / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report
