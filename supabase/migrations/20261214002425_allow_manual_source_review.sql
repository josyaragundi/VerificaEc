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