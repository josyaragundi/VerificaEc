-- Trazabilidad completa de la fuente oficial registrada desde Administración.
alter table public.documents
  add column official_source_page_url text,
  add column official_pdf_url text,
  add column published_on date;

-- La primera carga ya provenía de enlaces directos oficiales del CNE. Se
-- conserva esa procedencia como fuente oficial para no perder trazabilidad.
update public.documents
set official_source_page_url = coalesce(official_source_page_url, cne_source_url),
    official_pdf_url = coalesce(official_pdf_url, cne_source_url)
where official_source_page_url is null or official_pdf_url is null;

alter table public.documents
  alter column official_source_page_url set not null;

comment on column public.documents.official_source_page_url is
  'Página oficial del CNE donde se publica o referencia el documento.';
comment on column public.documents.official_pdf_url is
  'URL directa del PDF oficial del CNE, cuando existe.';
comment on column public.documents.published_on is
  'Fecha de publicación del documento según la fuente oficial.';

create index documents_official_source_page_url_idx
  on public.documents (official_source_page_url);

create or replace function public.register_document_source_v3(
  p_path text,
  p_name text,
  p_type text,
  p_bytes bigint,
  p_source_page_url text,
  p_official_pdf_url text,
  p_title text,
  p_candidate uuid default null,
  p_candidate_name text default null,
  p_office text default null,
  p_election_name text default null,
  p_province_name text default null,
  p_canton_name text default null,
  p_organization text default null,
  p_published_on date default null,
  p_consulted_on date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  plan public.documents%rowtype;
  election public.elections%rowtype;
  province public.jurisdictions%rowtype;
  jurisdiction public.jurisdictions%rowtype;
  candidate public.candidates%rowtype;
  linked_document uuid;
  canonical_url text;
  election_code text;
  province_code text;
  canton_code text;
begin
  if not public.is_admin() then
    raise exception 'Se requieren permisos de administración.' using errcode = '42501';
  end if;
  if p_source_page_url is null
     or p_source_page_url !~ '^https://([a-z0-9-]+\.)*cne\.gob\.ec(/|$)'
  then
    raise exception 'Registra una URL HTTPS de la página oficial del CNE.';
  end if;
  if p_official_pdf_url is not null
     and p_official_pdf_url !~ '^https://([a-z0-9-]+\.)*cne\.gob\.ec(/|$)'
  then
    raise exception 'La URL directa del PDF debe pertenecer al CNE.';
  end if;
  if not exists (
    select 1 from storage.objects where bucket_id = 'source-documents' and name = p_path
  ) then
    raise exception 'No se encontró el archivo en el almacenamiento privado.';
  end if;
  if coalesce(length(btrim(p_title)), 0) not between 3 and 220
     or coalesce(length(btrim(p_candidate_name)), 0) not between 2 and 160
     or coalesce(length(btrim(p_office)), 0) not between 2 and 140
     or coalesce(length(btrim(p_election_name)), 0) not between 2 and 180
     or coalesce(length(btrim(p_province_name)), 0) not between 2 and 140
     or (p_canton_name is not null and length(btrim(p_canton_name)) > 140)
  then
    raise exception 'Completa título, candidatura, dignidad, proceso electoral y provincia.';
  end if;
  if coalesce(p_consulted_on, timezone('America/Guayaquil', now())::date) > timezone('America/Guayaquil', now())::date then
    raise exception 'La fecha de consulta no puede estar en el futuro.';
  end if;

  canonical_url := coalesce(nullif(btrim(p_official_pdf_url), ''), btrim(p_source_page_url));
  perform pg_advisory_xact_lock(hashtextextended(canonical_url, 0));
  select * into plan from public.documents
  where cne_source_url = canonical_url
     or official_source_page_url = btrim(p_source_page_url)
     or (p_official_pdf_url is not null and official_pdf_url = btrim(p_official_pdf_url))
  order by consultation_enabled desc, (processing_status = 'ready') desc, created_at desc
  limit 1;

  if plan.id is null then
    select * into election from public.elections
    where lower(name) = lower(btrim(p_election_name)) order by id limit 1;
    if election.id is null then
      election_code := 'ADMIN-' || substr(md5(lower(btrim(p_election_name))), 1, 20);
      insert into public.elections (code, name)
      values (election_code, btrim(p_election_name))
      returning * into election;
    end if;

    select * into province from public.jurisdictions
    where lower(name) = lower(btrim(p_province_name)) and kind = 'province'
    order by id limit 1;
    if province.id is null then
      province_code := 'ADMIN-' || substr(md5('province|' || lower(btrim(p_province_name))), 1, 20);
      insert into public.jurisdictions (code, name, kind)
      values (province_code, btrim(p_province_name), 'province')
      returning * into province;
    end if;

    if nullif(btrim(p_canton_name), '') is null then
      jurisdiction := province;
    else
      select * into jurisdiction from public.jurisdictions
      where lower(name) = lower(btrim(p_canton_name)) and kind = 'canton'
        and parent_id = province.id
      order by id limit 1;
      if jurisdiction.id is null then
        canton_code := 'ADMIN-' || substr(md5('canton|' || province.id::text || '|' || lower(btrim(p_canton_name))), 1, 20);
        insert into public.jurisdictions (code, name, kind, parent_id)
        values (canton_code, btrim(p_canton_name), 'canton', province.id)
        returning * into jurisdiction;
      end if;
    end if;

    if p_candidate is not null then
      select * into candidate from public.candidates where id = p_candidate;
    else
      select * into candidate from public.candidates
      where election_id = election.id and jurisdiction_id = jurisdiction.id
        and lower(name) = lower(btrim(p_candidate_name))
        and lower(office) = lower(btrim(p_office))
      order by id limit 1;
      if candidate.id is null then
        insert into public.candidates (election_id, jurisdiction_id, name, office, political_organization)
        values (election.id, jurisdiction.id, btrim(p_candidate_name), btrim(p_office), left(nullif(btrim(p_organization), ''), 160))
        returning * into candidate;
      end if;
    end if;
    if candidate.id is null then
      raise exception 'No se encontró la candidatura seleccionada.';
    end if;

    insert into public.documents (
      candidate_id, election_id, jurisdiction_id, office, title, cne_source_url,
      official_source_page_url, official_pdf_url, published_on, storage_path, consulted_on
    )
    values (
      candidate.id, candidate.election_id, candidate.jurisdiction_id, candidate.office,
      btrim(p_title), canonical_url, btrim(p_source_page_url), nullif(btrim(p_official_pdf_url), ''),
      p_published_on, p_path, coalesce(p_consulted_on, timezone('America/Guayaquil', now())::date)
    )
    returning * into plan;
  else
    if p_candidate is not null and plan.candidate_id <> p_candidate then
      raise exception 'La fuente ya está registrada para otra candidatura.';
    end if;
    update public.documents
    set title = btrim(p_title),
        cne_source_url = canonical_url,
        official_source_page_url = btrim(p_source_page_url),
        official_pdf_url = nullif(btrim(p_official_pdf_url), ''),
        published_on = p_published_on,
        consulted_on = coalesce(p_consulted_on, consulted_on)
    where id = plan.id
    returning * into plan;
  end if;

  insert into public.document_source_uploads (
    storage_path, original_name, content_type, size_bytes, document_id, status, uploaded_by, linked_at
  )
  values (p_path, p_name, p_type, p_bytes, plan.id, 'ocr_pending', auth.uid(), now())
  on conflict (storage_path) do update set
    document_id = excluded.document_id, status = 'ocr_pending', linked_at = now(), error_message = null
  where public.document_source_uploads.document_id is null
    and public.document_source_uploads.status = 'uploaded'
  returning document_id into linked_document;
  if linked_document is null and not exists (
    select 1 from public.document_source_uploads where storage_path = p_path and document_id = plan.id
  ) then
    raise exception 'El archivo ya está vinculado con otro documento.';
  end if;
  return plan.id;
end;
$$;

revoke all on function public.register_document_source_v3(
  text, text, text, bigint, text, text, text, uuid, text, text, text, text, text, text, date, date
) from public, anon;
grant execute on function public.register_document_source_v3(
  text, text, text, bigint, text, text, text, uuid, text, text, text, text, text, text, date, date
) to authenticated;

-- Un documento puede tener solo la página oficial como procedencia cuando el
-- CNE no publica un PDF directo. En ese caso se analiza la copia local cargada.
create or replace function public.publish_document_source(
  p_path text, p_pages integer[], p_revision timestamptz, p_vectors jsonb default '{}'
)
returns integer[]
language plpgsql security invoker set search_path = ''
as $$
declare
  upload public.document_source_uploads%rowtype;
  plan public.documents%rowtype;
  selected integer[];
  first_page integer;
begin
  if not public.is_admin() then
    raise exception 'Se requieren permisos de administración.' using errcode = '42501';
  end if;
  select * into upload from public.document_source_uploads where storage_path = p_path for update;
  if upload.status = 'ready' and upload.published_at is not null then
    return upload.published_pages;
  end if;
  if upload.id is null or upload.status <> 'review_required' or upload.document_id is null then
    raise exception 'El análisis del archivo todavía no está listo para revisión.';
  end if;
  if upload.processed_at is distinct from p_revision then
    raise exception 'La transcripción cambió. Vuelve a abrir la revisión antes de publicar.';
  end if;
  if coalesce(upload.source_verification, 'unavailable') = 'unavailable'
     and exists (select 1 from public.documents d where d.id = upload.document_id and d.official_pdf_url is not null)
  then
    raise exception 'Comprueba el enlace oficial antes de publicar.';
  end if;
  select * into plan from public.documents where id = upload.document_id for update;
  if plan.id is null or plan.official_source_page_url is null then
    raise exception 'Se requiere una página oficial del CNE.';
  end if;
  select array_agg(page.page order by page.page) into selected
  from jsonb_to_recordset(upload.ocr_pages) as page(page integer, text text)
  where page.page > 0 and page.page = any(p_pages) and nullif(btrim(page.text), '') is not null;
  if coalesce(cardinality(p_pages), 0) not between 1 and 160
     or cardinality(selected) is distinct from cardinality(p_pages) then
    raise exception 'Selecciona páginas con texto que hayas cotejado con el PDF del CNE.';
  end if;

  with fragments as materialized (
    select * from public.reviewed_source_fragments(p_path, selected)
  ), inserted_pages as (
    insert into public.document_pages (document_id, page_number, extracted_text)
    select plan.id, page.page, page.text
    from jsonb_to_recordset(upload.ocr_pages) as page(page integer, text text)
    where page.page = any(selected)
      and exists (select 1 from fragments where fragments.page_number = page.page)
    on conflict (document_id, page_number) do nothing
    returning id, page_number
  )
  insert into public.document_chunks (document_page_id, chunk_index, content, embedding)
  select page.id, fragment.chunk_index, fragment.content,
         (p_vectors ->> (fragment.page_number || ':' || fragment.chunk_index))::extensions.vector
  from fragments as fragment
    join inserted_pages as page on page.page_number = fragment.page_number;

  select min(page_number) into first_page
  from public.document_pages as page where page.document_id = plan.id
    and exists (select 1 from public.document_chunks as chunk where chunk.document_page_id = page.id);
  if first_page is null then
    raise exception 'El documento no tiene fragmentos para el chat.';
  end if;
  update public.documents set
    consultation_enabled = true, processing_status = 'ready', source_page = first_page,
    storage_path = case when plan.processing_status = 'ready' then plan.storage_path else p_path end
  where id = plan.id;
  update public.document_source_uploads set
    status = 'ready', published_pages = selected, published_by = auth.uid(),
    published_at = now(), error_message = null
  where id = upload.id;
  return selected;
end;
$$;
