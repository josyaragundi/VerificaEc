"""CLI para preparar el catálogo auditable de planes del CNE."""

from argparse import ArgumentParser
from datetime import date
from pathlib import Path

from . import ingest_documents


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--consulted-on", type=date.fromisoformat, required=True)
    args = parser.parse_args()
    ingest_documents(args.manifest, args.output, args.consulted_on)


if __name__ == "__main__":
    main()
