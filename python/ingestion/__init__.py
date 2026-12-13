"""Prepara planes oficiales del CNE para el catálogo de VerificaEC."""

from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.request import urlopen
from uuid import NAMESPACE_URL, uuid5


CNE_PLAN = re.compile(r"https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/\d+/\d+/\d+")
PRIVATE_LINE = re.compile(r"\b\d{9,13}\b|\b\d[\s.\-]{1,2}(?:\d[\s.\-]?){7,11}\d\b|@|\bc[eé]dula\b|\bfirma(?:do)? electr[oó]nic", re.I)
ELECTION = "EC-SECCIONALES-2027"


def quote(value: str) -> str:
    """Representa texto de una fuente como literal SQL."""
    return "'" + value.replace("\x00", "").replace("'", "''") + "'"


def read_reviewed_pages(path: Path, pdf_digest: str) -> tuple[dict[str, list[str]], str]:
    """Abre una transcripción revisada que corresponde exactamente al PDF cotejado."""
    sidecar = path.read_bytes()
    review = json.loads(sidecar)
    if review.get("pdf_sha256") != pdf_digest:
        raise ValueError(f"La transcripción revisada corresponde a otro PDF: {path.stem}")
    pages = review.get("pages")
    if not isinstance(pages, dict) or not pages:
        raise ValueError(f"La transcripción revisada no enumera páginas: {path.stem}")
    for page, fragments in pages.items():
        if not page.isdecimal() or int(page) < 1 or not isinstance(fragments, list) or not fragments:
            raise ValueError(f"Página de transcripción inválida: {path.stem}, página {page}")
        if any(not isinstance(line, str) or not line.strip() or PRIVATE_LINE.search(line) for line in fragments):
            raise ValueError(f"La transcripción contiene texto inválido: {path.stem}, página {page}")
    return pages, sha256(sidecar).hexdigest()


def ingest_documents(manifest: Path, output: Path, consulted_on: date) -> None:
    """Genera una transacción de carga por plan, conservando la página de origen."""
    import pymupdf

    output.mkdir(parents=True, exist_ok=True)
    for plan in json.loads(manifest.read_text(encoding="utf-8")):
        url = plan["url"]
        if not CNE_PLAN.fullmatch(url):
            raise ValueError(f"URL de plan del CNE inválida: {url}")
        source_key = "_".join(url.split("/")[-3:])
        cached_pdf = output / f"{source_key}.pdf"
        if cached_pdf.exists():
            pdf = cached_pdf.read_bytes()
        else:
            with urlopen(url, timeout=20) as response:
                if response.geturl() != url:
                    raise ValueError(f"El enlace oficial cambió: {source_key}")
                pdf = response.read(plan["bytes"] + 1)
        if len(pdf) != plan["bytes"] or not pdf.startswith(b"%PDF-"):
            raise ValueError(f"El plan oficial difiere de la copia cotejada: {source_key}")
        if not cached_pdf.exists():
            cached_pdf.write_bytes(pdf)

        digest = sha256(pdf).hexdigest()
        if plan.get("sha256", digest) != digest:
            raise ValueError(f"El PDF no coincide con la huella cotejada: {source_key}")
        revision = json.dumps(plan["pages"], separators=(",", ":"))
        reviewed_pages = None
        if plan.get("reviewed_ocr"):
            reviewed_pages, review_digest = read_reviewed_pages(output / "ocr-reviewed" / f"{source_key}.json", digest)
            revision += f":ocr:{review_digest}"
        document_id = str(uuid5(NAMESPACE_URL, f"{url}:{digest}:{revision}:v1"))
        candidate_id = str(uuid5(NAMESPACE_URL, f"verifica-ec/{ELECTION}/{plan['district']}/{plan['name']}"))
        office = quote(plan["office"])
        jurisdiction_code = quote(plan["district"])
        title = quote(f"Plan de trabajo 2027–2031 de {plan['name']}")
        election_id = f"(select id from public.elections where code = {quote(ELECTION)})"
        jurisdiction_id = f"(select id from public.jurisdictions where code = {jurisdiction_code})"

        pages = []
        chunks = []
        first, last = plan["pages"]
        with pymupdf.open(stream=pdf, filetype="pdf") as document:
            if not 1 <= first <= last <= len(document):
                raise ValueError(f"Rango de páginas fuera del documento: {source_key}")
            for number in range(first, last + 1):
                page = document[number - 1]
                if reviewed_pages is None:
                    lines = (line for block in page.get_text("blocks", sort=True)
                             if block[6] == 0 for line in block[4].splitlines())
                    relevant = " ".join(line for line in lines if not PRIVATE_LINE.search(line)).split()
                    fragments = [" ".join(relevant[offset:offset + 130]) for offset in range(0, len(relevant), 105)]
                else:
                    fragments = reviewed_pages.get(str(number), [])
                page_fragment_id = str(uuid5(NAMESPACE_URL, f"{document_id}/{number}"))
                fragments = [fragment for fragment in fragments if len(fragment.split()) >= 12]
                if not fragments:
                    continue
                pages.append(f"('{page_fragment_id}', '{document_id}', {number})")
                for index, fragment in enumerate(fragments):
                    chunks.append(f"('{page_fragment_id}', {index}, {quote(fragment)})")

        if not chunks:
            raise ValueError(f"El plan requiere OCR o revisión del rango: {source_key}")

        page_values = ",\n".join(pages)
        chunk_values = ",\n".join(chunks)
        sql = f"""begin;
set local standard_conforming_strings = on;
insert into public.elections (code, name) values ({quote(ELECTION)}, 'Elecciones seccionales 2027') on conflict (code) do nothing;
insert into public.jurisdictions (code, name, kind) values ('EC-G', 'Guayas', 'province') on conflict (code) do nothing;
"""
        if plan["district"] != "EC-G":
            sql += f"""insert into public.jurisdictions (code, name, kind, parent_id)
values ({jurisdiction_code}, {quote(plan['jurisdiction'])}, 'canton', (select id from public.jurisdictions where code = 'EC-G')) on conflict (code) do nothing;
"""
        sql += f"""insert into public.candidates (id, election_id, jurisdiction_id, name, office)
values ('{candidate_id}', {election_id}, {jurisdiction_id}, {quote(plan['name'])}, {office}) on conflict (id) do nothing;
insert into public.documents (id, candidate_id, election_id, jurisdiction_id, office, title, cne_source_url, storage_path, consulted_on)
values ('{document_id}', '{candidate_id}', {election_id}, {jurisdiction_id}, {office}, {title}, {quote(url)},
  'external/cne/{document_id}.pdf', '{consulted_on.isoformat()}') on conflict (id) do nothing;
insert into public.document_pages (id, document_id, page_number) values
{page_values}
on conflict (document_id, page_number) do nothing;
insert into public.document_chunks (document_page_id, chunk_index, content) values
{chunk_values}
on conflict (document_page_id, chunk_index) do nothing;
update public.documents set consultation_enabled = false where candidate_id = '{candidate_id}' and cne_source_url = {quote(url)} and id <> '{document_id}';
update public.documents set processing_status = 'ready', consultation_enabled = true, consulted_on = '{consulted_on.isoformat()}' where id = '{document_id}';
commit;
"""
        (output / f"plan_{source_key}.sql").write_text(sql, encoding="utf-8")
        print(f"{plan['name']}: {len(pages)} páginas, {len(chunks)} fragmentos")
