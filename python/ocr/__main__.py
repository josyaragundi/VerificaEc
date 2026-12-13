"""Genera transcripciones de revisión sin publicarlas automáticamente."""

from argparse import ArgumentParser
import json
from pathlib import Path

from . import recognize_text


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--pages", nargs="+", type=int, required=True)
    parser.add_argument("--model-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--rotation", type=int, choices=[0, 90, 180, 270], default=0)
    args = parser.parse_args()
    lines = recognize_text(args.pdf, args.pages, args.model_root, args.rotation)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(lines, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
