"""La evidencia de referencia no debe sustituir a los resultados de búsqueda."""

from pathlib import Path

from python.dataset import LABELS, Sample
from python.evaluation import retrieved


def test_empty_search_and_wrong_page_are_preserved(monkeypatch):
    samples = [
        Sample("plan", 3, "evidencia anotada", "afirmación sin resultado", "supported", "test"),
        Sample("plan", 4, "evidencia anotada", "segunda afirmación", "contradicted", "test"),
    ]

    def score(model, pairs):
        assert pairs == [("otro fragmento", "segunda afirmación")]
        return LABELS, [[0.80, 0.15, 0.05]]

    monkeypatch.setattr(retrieved, "score_multilingual_nli", score)
    report = retrieved.evaluate_retrieval(
        samples, [None, {"excerpt": "otro fragmento", "page": 5}], Path("model"), 0.65, 0.15
    )
    assert report["retrieved"] == 1
    assert report["correct_page"] == report["full_evidence"] == 0
    assert report["model_abstentions"] == 0
    assert report["cases"][0]["decision"]["label"] == "insufficient_evidence"
    assert report["with_verification"]["false_accepted_claims"] == 1
    assert report["with_verification"]["accuracy"] == 0
