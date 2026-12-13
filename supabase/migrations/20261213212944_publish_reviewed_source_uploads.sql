alter table public.document_source_uploads
  add column source_verification text
    check (source_verification in ('matching', 'different', 'unavailable')),
  add column analysis_started_at timestamptz,
  add column published_pages integer[],
  add column published_by uuid references auth.users (id) on delete set null,
  add column published_at timestamptz;

comment on column public.document_source_uploads.ocr_pages is
  'Transcripción privada. Las páginas programáticas cotejadas se publican por separado, conservando la página física.';

grant insert on public.documents, public.candidates to authenticated;
grant update (consultation_enabled, processing_status, source_page, storage_path, consulted_on)
  on public.documents to authenticated;

create policy admin_documents_read on public.documents
  for select to authenticated using ((select public.is_admin()));
create policy admin_candidates_insert on public.candidates
  for insert to authenticated with check ((select public.is_admin()));

create function public.register_document_source(
  p_path text,
  p_name text,
  p_type text,
  p_bytes bigint,
  p_source_url text,
  p_candidate uuid,
  p_title text default null,
  p_candidate_name text default null,
  p_office text default null,
  p_election uuid default null,
  p_jurisdiction uuid default null,
  p_organization text default null
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  plan public.documents%rowtype;
  candidate public.candidates%rowtype;
  linked_document uuid;
begin
  if not public.is_admin() then
    raise exception 'Se requieren permisos de administración.' using errcode = '42501';
  end if;
  if p_source_url is null or p_source_url !~
    '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  then
    raise exception 'Pega el enlace directo del PDF oficial del CNE.';
  end if;
  if not exists (
    select 1 from storage.objects where bucket_id = 'source-documents' and name = p_path
  ) then
    raise exception 'No se encontró el archivo en el almacenamiento privado.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_source_url, 0));
  select * into plan from public.documents
  where cne_source_url = p_source_url
  order by consultation_enabled desc, (processing_status = 'ready') desc, created_at desc
  limit 1;

  if plan.id is not null then
    if (p_candidate is not null and plan.candidate_id <> p_candidate)
       or nullif(btrim(p_candidate_name), '') is not null then
      raise exception 'El enlace ya está registrado para otra candidatura.';
    end if;
  else
    if p_candidate is not null then
      select * into candidate from public.candidates where id = p_candidate;
    else
      if coalesce(length(btrim(p_candidate_name)), 0) not between 2 and 160
         or coalesce(length(btrim(p_office)), 0) not between 2 and 140
         or p_election is null or p_jurisdiction is null then
        raise exception 'Selecciona una candidatura o completa sus datos.';
      end if;
      perform pg_advisory_xact_lock(hashtextextended(
        concat_ws('|', p_election, p_jurisdiction, lower(btrim(p_candidate_name)), lower(btrim(p_office))), 1
      ));
      select * into candidate from public.candidates
        where election_id = p_election and jurisdiction_id = p_jurisdiction
          and lower(name) = lower(btrim(p_candidate_name))
          and lower(office) = lower(btrim(p_office))
        order by id limit 1;
      if candidate.id is null then
        insert into public.candidates (election_id, jurisdiction_id, name, office, political_organization)
        values (p_election, p_jurisdiction, btrim(p_candidate_name), btrim(p_office),
                left(nullif(btrim(p_organization), ''), 160))
        returning * into candidate;
      end if;
    end if;
    if candidate.id is null then
      raise exception 'No se encontró la candidatura seleccionada.';
    end if;
    if coalesce(length(btrim(p_title)), 0) not between 3 and 220 then
      raise exception 'Escribe el título del documento.';
    end if;
    insert into public.documents (
      candidate_id, election_id, jurisdiction_id, office, title, cne_source_url, storage_path, consulted_on
    )
    values (candidate.id, candidate.election_id, candidate.jurisdiction_id, candidate.office,
            btrim(p_title), p_source_url, p_path, timezone('America/Guayaquil', now())::date)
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

-- Se usa la misma fragmentación para generar vectores y publicar el contenido.
-- Se conservan las páginas y las citas que ya existen en el corpus.
create function public.reviewed_source_fragments(p_path text, p_pages integer[])
returns table (page_number integer, chunk_index integer, content text)
language sql stable security invoker set search_path = ''
as $$
  with selected as (
    select page.page as number,
           regexp_split_to_array(btrim(page.text), '\s+') as words
    from public.document_source_uploads as upload
      cross join lateral jsonb_to_recordset(upload.ocr_pages) as page(page integer, text text)
    where public.is_admin() and upload.storage_path = p_path and upload.status = 'review_required'
      and page.page = any(p_pages) and btrim(page.text) <> ''
      and not exists (
        select 1 from public.document_pages as indexed
        where indexed.document_id = upload.document_id and indexed.page_number = page.page
      )
  )
  select number, (start_word - 1) / 115, array_to_string(words[start_word:start_word + 144], ' ')
  from selected
  cross join lateral generate_series(1, greatest(1, cardinality(words) - 30), 115) as starts(start_word)
  order by number, start_word;
$$;

create function public.publish_document_source(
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
  if coalesce(upload.source_verification, 'unavailable') = 'unavailable' then
    raise exception 'Comprueba el enlace oficial antes de publicar.';
  end if;

  select * into plan from public.documents where id = upload.document_id for update;
  if plan.id is null or plan.cne_source_url !~
    '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  then
    raise exception 'Se requiere un enlace oficial del CNE.';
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
    storage_path = case when plan.processing_status = 'ready' then plan.storage_path else p_path end,
    consulted_on = timezone('America/Guayaquil', now())::date
  where id = plan.id;
  update public.document_source_uploads set
    status = 'ready', published_pages = selected, published_by = auth.uid(),
    published_at = now(), error_message = null
  where id = upload.id;
  return selected;
end;
$$;

revoke all on function
  public.register_document_source(text, text, text, bigint, text, uuid, text, text, text, uuid, uuid, text),
  public.reviewed_source_fragments(text, integer[]),
  public.publish_document_source(text, integer[], timestamptz, jsonb)
from public, anon;
grant execute on function
  public.register_document_source(text, text, text, bigint, text, uuid, text, text, text, uuid, uuid, text),
  public.reviewed_source_fragments(text, integer[]),
  public.publish_document_source(text, integer[], timestamptz, jsonb)
to authenticated;
