create function public.register_document_source_v2(
  p_path text,
  p_name text,
  p_type text,
  p_bytes bigint,
  p_source_url text,
  p_title text,
  p_candidate_name text,
  p_office text,
  p_election_name text,
  p_jurisdiction_name text,
  p_organization text default null,
  p_jurisdiction_kind text default 'province'
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  plan public.documents%rowtype;
  election public.elections%rowtype;
  jurisdiction public.jurisdictions%rowtype;
  candidate public.candidates%rowtype;
  linked_document uuid;
  election_code text;
  jurisdiction_code text;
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
  if coalesce(length(btrim(p_title)), 0) not between 3 and 220
     or coalesce(length(btrim(p_candidate_name)), 0) not between 2 and 160
     or coalesce(length(btrim(p_office)), 0) not between 2 and 140
     or coalesce(length(btrim(p_election_name)), 0) not between 2 and 180
     or coalesce(length(btrim(p_jurisdiction_name)), 0) not between 2 and 140
  then
    raise exception 'Completa el título, la candidatura, el cargo, la elección y la jurisdicción.';
  end if;
  if p_jurisdiction_kind not in ('country', 'province', 'canton', 'parish') then
    raise exception 'La jurisdicción no es válida.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_source_url, 0));
  select * into plan from public.documents
  where cne_source_url = p_source_url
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

    select * into jurisdiction from public.jurisdictions
    where lower(name) = lower(btrim(p_jurisdiction_name)) and kind = p_jurisdiction_kind
    order by id limit 1;
    if jurisdiction.id is null then
      jurisdiction_code := 'ADMIN-' || substr(md5(lower(p_jurisdiction_kind || '|' || btrim(p_jurisdiction_name))), 1, 20);
      insert into public.jurisdictions (code, name, kind)
      values (jurisdiction_code, btrim(p_jurisdiction_name), p_jurisdiction_kind)
      returning * into jurisdiction;
    end if;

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

    insert into public.documents (
      candidate_id, election_id, jurisdiction_id, office, title, cne_source_url, storage_path, consulted_on
    )
    values (
      candidate.id, election.id, jurisdiction.id, candidate.office, btrim(p_title), p_source_url, p_path,
      timezone('America/Guayaquil', now())::date
    )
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

revoke all on function public.register_document_source_v2(
  text, text, text, bigint, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.register_document_source_v2(
  text, text, text, bigint, text, text, text, text, text, text, text, text
) to authenticated;
