create function verifica_private.search_electoral_semantic(
  p_embedding extensions.vector(1024), p_candidate uuid
)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security definer set search_path = ''
as $$
  with ranked as (
    select d.id, d.title, c.name as candidate, d.office, j.name as jurisdiction,
      d.cne_source_url, p.page_number, ch.content,
      ch.embedding operator(extensions.<=>) p_embedding as distance,
      row_number() over (
        partition by d.id
        order by ch.embedding operator(extensions.<=>) p_embedding, ch.id
      ) as candidate_rank
    from public.document_chunks ch
    join public.document_pages p on p.id = ch.document_page_id
    join public.documents d on d.id = p.document_id
    join public.candidates c on c.id = d.candidate_id
    join public.jurisdictions j on j.id = d.jurisdiction_id
    where ch.embedding is not null
      and extensions.vector_dims(p_embedding) = 1024
      and d.consultation_enabled and d.processing_status = 'ready'
      and (p_candidate is null or d.candidate_id = p_candidate)
      and d.cne_source_url ~ '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  )
  select id, title, candidate, office, jurisdiction, cne_source_url, page_number,
    array_to_string((regexp_split_to_array(trim(content), '\s+'))[1:48], ' ')
  from ranked
  where candidate_rank = 1 and distance <= 0.45
  order by distance, id
  limit 5;
$$;

revoke all on function verifica_private.search_electoral_semantic(extensions.vector, uuid) from public;
grant execute on function verifica_private.search_electoral_semantic(extensions.vector, uuid) to anon, authenticated;

create function public.search_electoral_semantic(
  p_embedding extensions.vector(1024), p_candidate uuid default null
)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security invoker set search_path = ''
as $$
  select * from verifica_private.search_electoral_semantic(p_embedding, p_candidate);
$$;

revoke all on function public.search_electoral_semantic(extensions.vector, uuid) from public;
grant execute on function public.search_electoral_semantic(extensions.vector, uuid) to anon, authenticated;
