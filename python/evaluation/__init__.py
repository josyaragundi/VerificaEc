"""Métricas comparables con y sin verificación sobre los mismos pares."""

from python.dataset import LABELS
from python.inference import decide


def classification_metrics(expected, predicted) -> dict:
    from sklearn.metrics import accuracy_score, confusion_matrix, f1_score

    accepted = sum(label == "supported" for label in predicted)
    false_accepts = sum(p == "supported" and t != "supported" for p, t in zip(predicted, expected, strict=True))
    return {"accuracy": accuracy_score(expected, predicted),
            "macro_f1": f1_score(expected, predicted, labels=LABELS, average="macro", zero_division=0),
            "accepted_claims": accepted, "false_accepted_claims": false_accepts,
            "support_precision": (accepted - false_accepts) / accepted if accepted else None,
            "confusion": confusion_matrix(expected, predicted, labels=LABELS).tolist()}


def evaluate_system(labels, expected, scores, threshold: float, min_margin: float) -> dict:
    """Mide rendimiento, falsos respaldos y abstenciones del piloto."""
    decisions = [decide(labels, row, threshold, min_margin) for row in scores]

    return {"samples": len(expected), "label_order": list(LABELS),
            "without_verification": classification_metrics(expected, ["supported"] * len(expected)),
            "classifier": classification_metrics(expected, [item["predicted"] for item in decisions]),
            "with_abstention": classification_metrics(expected, [item["label"] for item in decisions]),
            "abstentions": sum(item["abstained"] for item in decisions)}
