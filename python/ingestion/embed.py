"""Genera lotes SQL idempotentes de BGE-M3 para los fragmentos oficiales."""

from argparse import ArgumentParser
import json
from math import isfinite
from os import environ
from pathlib import Path
import re
from urllib.request import Request, urlopen
from uuid import UUID


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="JSON de Supabase con rows: [{id, content}]")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    account = environ["CLOUDFLARE_ACCOUNT_ID"]
    if not re.fullmatch(r"[a-f0-9]{32}", account):
        raise ValueError("Identificador de cuenta Cloudflare inválido.")
    token = environ["CLOUDFLARE_API_TOKEN"]
    rows = json.loads(args.input.read_text(encoding="utf-8-sig"))["rows"]
    args.output.mkdir(parents=True, exist_ok=True)
    for offset in range(0, len(rows), 24):
        batch = rows[offset:offset + 24]
        identifiers = [UUID(row["id"]) for row in batch]
        texts = [row["content"] for row in batch]
        if not all(isinstance(text, str) and text.strip() for text in texts):
            raise ValueError("Todos los fragmentos requieren texto.")
        request = Request(
            f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/@cf/baai/bge-m3",
            data=json.dumps({"text": texts}).encode("utf-8"),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )
        with urlopen(request, timeout=45) as response:
            vectors = json.load(response)["result"]["data"]
        values = []
        for identifier, vector in zip(identifiers, vectors, strict=True):
            if len(vector) != 1024 or not all(isfinite(value) for value in vector):
                raise ValueError("Workers AI devolvió un vector inválido.")
            encoded = json.dumps([round(value, 6) for value in vector], separators=(",", ":"))
            values.append(f"('{identifier}','{encoded}')")
        sql = (
            "update public.document_chunks as ch\n"
            "set embedding = batch.embedding::extensions.vector\n"
            "from (values\n" + ",\n".join(values) + "\n) as batch(id, embedding)\n"
            "where ch.id = batch.id::uuid and ch.embedding is null;\n"
        )
        (args.output / f"vectors_{offset // 24 + 1:04}.sql").write_text(sql, encoding="utf-8")


if __name__ == "__main__":
    main()
