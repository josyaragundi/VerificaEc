"""Regresiones del comportamiento experimental de abstención."""

from python.dataset import LABELS
from python.evaluation import evaluate_system
from python.inference import decide


def test_ambiguous_evidence_is_not_accepted() -> None:
    result = decide(LABELS, (0.45, 0.39, 0.16), threshold=0.65, min_margin=0.15)
    assert result["label"] == "insufficient_evidence"
    assert result["predicted"] == "supported"
    assert result["abstained"] is True


def test_report_counts_false_support_and_keeps_abstention_visible() -> None:
    results = evaluate_system(LABELS, ["supported", "contradicted"],
                              [(0.82, 0.10, 0.08), (0.41, 0.37, 0.22)], 0.65, 0.15)
    assert results["without_verification"]["false_accepted_claims"] == 1
    assert results["classifier"]["false_accepted_claims"] == 1
    assert results["with_abstention"]["false_accepted_claims"] == 0
    assert results["abstentions"] == 1
