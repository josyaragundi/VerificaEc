"""Entrena y evalúa el verificador documental piloto."""

from argparse import ArgumentParser
import json
from pathlib import Path

from python.dataset import build_dataset
from . import train_verifier


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    for option in ("annotations", "manifest", "pdf-dir", "model-dir", "output"):
        parser.add_argument(f"--{option}", type=Path, required=True)
    args = parser.parse_args()
    samples = build_dataset(args.annotations, args.manifest, args.pdf_dir)
    print(f"Dataset validado: {len(samples)} ejemplos.", flush=True)
    report = train_verifier(samples, args.model_dir, args.output)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
