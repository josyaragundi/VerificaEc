"""Evalúa la búsqueda publicada y el verificador local con planes reservados."""

from argparse import ArgumentParser
import json
from pathlib import Path
from time import sleep
from urllib.request import Request, urlopen

from python.dataset import Sample, build_dataset, normalized
from python.evaluation import classification_metrics
from python.evaluation.compare import fingerprint
from python.inference import decide, score_multilingual_nli

REVIEW = "https://verificaec-guayas.josyaragundip20.workers.dev"


def request_json(path: str, body: dict | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = Request(REVIEW + path, data=data, headers={
        "User-Agent": "VerificaEC-Evaluation/1.0", "Content-Type": "application/json",
    })
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def retrieve(samples: list[Sample], manifest: Path, interval: float = 4.5) -> list[dict | None]:
    """Solo la afirmación y el filtro de candidatura entran en la búsqueda."""
    catalog = request_json("/api/catalog")
    ids = {(row["name"], row["office"], row["jurisdiction"]): row["id"] for row in catalog}
    plans = {plan["url"]: plan for plan in json.loads(manifest.read_bytes())}
    results = []
    for index, sample in enumerate(samples):
        if index:
            sleep(interval)
        plan = plans[sample.source_url]
        key = (plan["name"], plan["office"], plan.get("jurisdiction", "Guayas"))
        response = request_json("/api/consult", {
            "question": sample.claim, "mode": "search", "candidateId": ids[key],
        })
        passages = response["passages"]
        if not passages:
            results.append(None)
            continue
        passage = passages[0]
        page = passage["page"]
        if (passage["candidate"] != plan["name"] or not isinstance(page, int) or page < 1
                or passage["sourceUrl"] != f"{sample.source_url}#page={page}"
                or not passage["excerpt"].strip()):
            raise ValueError(f"Resultado sin procedencia válida para {key}")
        results.append(passage)
    return results


def evaluate_retrieval(samples: list[Sample], passages: list[dict | None], model: Path,
                       threshold: float, margin: float) -> dict:
    pairs = [(p["excerpt"], s.claim) for s, p in zip(samples, passages, strict=True) if p]
    # Una búsqueda vacía no es una predicción del modelo.
    labels, scores = score_multilingual_nli(model, pairs) if pairs else ([], [])
    predictions = iter(scores)
    rows = []
    for sample, passage in zip(samples, passages, strict=True):
        if passage:
            decision = decide(labels, next(predictions), threshold, margin)
        else:
            decision = {"label": "insufficient_evidence", "abstained": True, "confidence": None}
        same_page = bool(passage and passage["page"] == sample.page)
        full_evidence = same_page and normalized(sample.evidence) in normalized(passage["excerpt"])
        rows.append({"claim": sample.claim, "expected": sample.label, "passage": passage,
                     "reference_page": sample.page, "same_page": same_page,
                     "full_evidence": full_evidence, "decision": decision})

    expected = [s.label for s in samples]
    predicted = [row["decision"]["label"] for row in rows]
    baseline = ["supported" if p else "insufficient_evidence" for p in passages]
    return {
        "examples": len(samples), "documents": len({s.source_url for s in samples}),
        "benchmark_sha256": fingerprint(samples), "threshold": threshold, "min_margin": margin,
        "retrieved": len(pairs), "correct_page": sum(row["same_page"] for row in rows),
        "full_evidence": sum(row["full_evidence"] for row in rows),
        "model_abstentions": sum(row["decision"]["abstained"] for row in rows if row["passage"]),
        "without_verification": classification_metrics(expected, baseline),
        "with_verification": classification_metrics(expected, predicted),
        "cases": rows,
    }


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    args = parser.parse_args()
    root = args.data_dir / "verifier"
    manifest = Path("python/ingestion/planes_2027.json")
    pdf_dir = args.data_dir / "cne"
    prior = build_dataset(root / "pilot_annotations.json", manifest, pdf_dir)
    previous = build_dataset(root / "benchmark-v2-annotations.json", manifest, pdf_dir, ("test",))
    samples = build_dataset(root / "benchmark-v3-annotations.json", manifest, pdf_dir, ("test",))
    if {s.source_url for s in samples} & {s.source_url for s in prior + previous}:
        raise ValueError("Hay planes ya evaluados en el conjunto reservado")
    model = root / "mdeberta-xnli"
    settings = json.loads((root / "benchmark-v2/comparison.json").read_bytes())
    revision = (model / "revision.txt").read_text(encoding="utf-8").strip()
    if revision != settings["nli_revision"]:
        raise ValueError("La revisión del modelo no coincide con la prueba anterior")
    passages = retrieve(samples, manifest)
    report = evaluate_retrieval(samples, passages, model, settings["threshold"], settings["min_margin"])
    report.update(nli_revision=revision, scope="candidate_filtered_search", endpoint=REVIEW)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "cases"}, indent=2))


if __name__ == "__main__":
    main()
