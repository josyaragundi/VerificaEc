"""Compara el piloto y un modelo NLI en planes reservados nuevos."""

from argparse import ArgumentParser
from dataclasses import asdict
from hashlib import sha256
import json
from pathlib import Path

from python.dataset import build_dataset
from python.evaluation import evaluate_system
from python.inference import score_multilingual_nli, score_pilot


def fingerprint(samples) -> str:
    serialized = json.dumps([asdict(sample) for sample in samples], sort_keys=True, ensure_ascii=False)
    return sha256(serialized.encode("utf-8")).hexdigest()


def compare(prior, benchmark, pilot_head: Path, pilot_model: Path, nli_model: Path) -> dict:
    """Exige documentos nuevos respecto de las tres particiones del piloto."""
    sources = {sample.source_url for sample in benchmark}
    if sources & {sample.source_url for sample in prior}:
        raise ValueError("La prueba nueva contiene documentos ya usados por el piloto")
    if json.loads(pilot_head.read_text(encoding="utf-8"))["dataset_sha256"] != fingerprint(prior):
        raise ValueError("Las anotaciones del piloto no coinciden con el clasificador")

    pairs = [(sample.evidence, sample.claim) for sample in benchmark]
    gold = [sample.label for sample in benchmark]
    head, pilot_scores = score_pilot(pilot_head, pilot_model, pairs)
    nli_labels, nli_scores = score_multilingual_nli(nli_model, pairs)
    threshold, margin = head["threshold"], head["min_margin"]
    return {
        "benchmark_sha256": fingerprint(benchmark),
        "documents": sorted(sources),
        "examples": len(benchmark),
        "scope": "fixed_evidence_pairs_on_unseen_plans",
        "threshold": threshold,
        "min_margin": margin,
        "xlm_pilot": evaluate_system(head["labels"], gold, pilot_scores, threshold, margin),
        "multilingual_nli": evaluate_system(nli_labels, gold, nli_scores, threshold, margin),
        "nli_model": (nli_model / "model_id.txt").read_text(encoding="utf-8").strip(),
        "nli_revision": (nli_model / "revision.txt").read_text(encoding="utf-8").strip(),
    }


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    for option in ("prior-annotations", "benchmark-annotations", "manifest", "pdf-dir",
                   "pilot-head", "pilot-model", "nli-model", "output"):
        parser.add_argument(f"--{option}", required=True, type=Path)
    args = parser.parse_args()
    prior = build_dataset(args.prior_annotations, args.manifest, args.pdf_dir)
    benchmark = build_dataset(args.benchmark_annotations, args.manifest, args.pdf_dir, ("test",))
    report = compare(prior, benchmark, args.pilot_head, args.pilot_model, args.nli_model)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for name in ("xlm_pilot", "multilingual_nli"):
        results = report[name]
        print(name, "macro F1", round(results["classifier"]["macro_f1"], 3),
              "abstenciones", results["abstentions"],
              "respaldos erróneos tras abstención", results["with_abstention"]["false_accepted_claims"])


if __name__ == "__main__":
    main()
