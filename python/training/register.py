"""Genera la carga privada de un experimento ya ejecutado y su conjunto validado."""

from argparse import ArgumentParser
from dataclasses import asdict
from hashlib import sha256
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from python.dataset import Sample, build_dataset
from python.ingestion import quote


def build_registration(samples: list[Sample], report: dict) -> str:
    serialized = json.dumps([asdict(sample) for sample in samples], sort_keys=True, ensure_ascii=False)
    fingerprint = sha256(serialized.encode("utf-8")).hexdigest()
    if fingerprint != report["dataset_sha256"]:
        raise ValueError("Los ejemplos no coinciden con el conjunto evaluado")

    model_id = uuid5(NAMESPACE_URL, f"verifica-ec/xlm-pilot-v1/{report['encoder_revision']}/{fingerprint}")
    experiment_id = uuid5(NAMESPACE_URL, f"verifica-ec/evaluation/{model_id}")
    model_version = f"pilot-v1-{fingerprint[:12]}"
    sample_rows = []
    provenance = {}
    for index, sample in enumerate(samples):
        sample_id = uuid5(NAMESPACE_URL, f"verifica-ec/{fingerprint}/{index}")
        provenance[str(sample_id)] = {"source_url": sample.source_url, "page": sample.page}
        chunk = f"""(select ch.id from public.document_chunks ch
join public.document_pages p on p.id = ch.document_page_id
join public.documents d on d.id = p.document_id
where d.cne_source_url = {quote(sample.source_url)} and d.consultation_enabled
  and p.page_number = {sample.page} and strpos(ch.content, {quote(sample.evidence)}) > 0
order by ch.chunk_index limit 1)"""
        sample_rows.append(f"('{sample_id}', {chunk}, {quote(sample.claim)}, {quote(sample.evidence)}, "
                           f"{quote(sample.label)}, {quote(sample.split)})")

    config = {**report, "scope": "fixed_evidence_pairs", "status": "experimental", "provenance": provenance}
    metrics = []
    for split in ("validation", "test"):
        for evaluation, mode in (("without_verification", "rag"), ("with_abstention", "rag_with_verification")):
            for metric, value in report[split][evaluation].items():
                if isinstance(value, (int, float)):
                    metrics.append(f"('{experiment_id}', '{mode}', '{split}/{metric}', {value})")
        metrics.append(f"('{experiment_id}', 'rag_with_verification', '{split}/abstentions', {report[split]['abstentions']})")

    return "\n".join([
        "begin;",
        "set local standard_conforming_strings = on;",
        "insert into public.training_samples (id, document_chunk_id, claim, evidence_text, label, split) values",
        ",\n".join(sample_rows) + " on conflict (id) do nothing;",
        "insert into public.model_versions (id, name, version, kind, artifact_path) values",
        f"('{model_id}', 'XLM-RoBERTa frozen + linear head', {quote(model_version)}, 'verifier', "
        "'local:data/verifier/xlm-pilot-v1/classifier.json') on conflict (id) do nothing;",
        "insert into public.experiments (id, name, dataset_version, verifier_model_version_id, configuration) values",
        f"('{experiment_id}', 'VerificaEC XLM piloto v1', '{fingerprint}', '{model_id}', "
        f"{quote(json.dumps(config, ensure_ascii=False))}::jsonb) on conflict (id) do nothing;",
        "insert into public.experiment_results (experiment_id, mode, metric, value) values",
        ",\n".join(metrics) + " on conflict (experiment_id, mode, metric) do nothing;",
        "commit;",
    ]) + "\n"


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    for option in ("annotations", "manifest", "pdf-dir", "report", "output"):
        parser.add_argument(f"--{option}", type=Path, required=True)
    args = parser.parse_args()
    samples = build_dataset(args.annotations, args.manifest, args.pdf_dir)
    report = json.loads(args.report.read_text(encoding="utf-8"))
    args.output.write_text(build_registration(samples, report), encoding="utf-8")


if __name__ == "__main__":
    main()
