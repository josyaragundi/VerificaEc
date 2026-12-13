"""Validación de pares de evidencia y afirmación para inferencia documental."""

from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
from unicodedata import normalize


LABELS = ("supported", "contradicted", "insufficient_evidence")
SPLITS = ("train", "validation", "test")


@dataclass(frozen=True)
class Sample:
    source_url: str
    page: int
    evidence: str
    claim: str
    label: str
    split: str


def normalized(text: str) -> str:
    """Normaliza el espaciado y las ligaduras para cotejar texto del PDF."""
    return " ".join(normalize("NFKC", text).split())


def build_dataset(annotations: Path, manifest: Path, pdf_dir: Path, splits: tuple[str, ...] = SPLITS) -> list[Sample]:
    """Coteja anotaciones con los PDF y conserva conjuntos separados por documento."""
    import pymupdf
    from python.ingestion import PRIVATE_LINE, read_reviewed_pages

    plans = {
        "_".join(plan["url"].split("/")[-3:]): plan
        for plan in json.loads(manifest.read_text(encoding="utf-8"))
    }
    records = json.loads(annotations.read_text(encoding="utf-8"))
    group_splits: dict[str, str] = {}
    used_pairs: set[tuple[str, int, str, str]] = set()
    used_evidence: dict[str, str] = {}
    samples = []
    evidence_cache: dict[tuple[str, int], list[str]] = {}
    for record in records:
        key, split, page = record["plan"], record["split"], record["page"]
        evidence = normalized(record["evidence"])
        if split not in splits or group_splits.setdefault(key, split) != split:
            raise ValueError(f"Partición incoherente para {key}")
        if not evidence or used_evidence.setdefault(evidence.casefold(), split) != split:
            raise ValueError(f"Evidencia vacía o repetida entre particiones: {key}, página {page}")
        plan = plans[key]
        if not plan["pages"][0] <= page <= plan["pages"][1]:
            raise ValueError(f"Página fuera del rango programático: {key}, página {page}")
        pdf = pdf_dir / f"{key}.pdf"
        if (key, page) not in evidence_cache:
            if plan.get("reviewed_ocr"):
                digest = sha256(pdf.read_bytes()).hexdigest()
                reviewed, _ = read_reviewed_pages(pdf_dir / "ocr-reviewed" / f"{key}.json", digest)
                paragraphs = reviewed.get(str(page), [])
            else:
                with pymupdf.open(pdf) as document:
                    lines = [line for block in document[page - 1].get_text("blocks", sort=True)
                             if block[6] == 0 for line in block[4].splitlines() if not PRIVATE_LINE.search(line)]
                paragraphs = [" ".join(lines)]
            evidence_cache[key, page] = [normalized(paragraph) for paragraph in paragraphs]
        if not any(evidence in paragraph for paragraph in evidence_cache[key, page]):
            raise ValueError(f"Evidencia no localizada en {key}, página {page}: {evidence!r}")
        if set(record["claims"]) != set(LABELS):
            raise ValueError(f"Se requieren las tres etiquetas en {key}, página {page}")
        for label in LABELS:
            claim = normalized(record["claims"][label])
            pair = (key, page, evidence.casefold(), claim.casefold())
            if not claim or pair in used_pairs:
                raise ValueError(f"Afirmación vacía o duplicada en {key}, página {page}")
            used_pairs.add(pair)
            samples.append(Sample(plan["url"], page, evidence, claim, label, split))

    for split in splits:
        if sum(group == split for group in group_splits.values()) < 2:
            raise ValueError(f"Se requieren al menos dos documentos distintos en {split}")
    return samples
