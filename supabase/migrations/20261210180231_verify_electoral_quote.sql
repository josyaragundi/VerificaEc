create function verifica_private.find_electoral_quote(p_quote text, p_candidate uuid)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security definer set search_path = ''
as $$
  with needle as (
    select regexp_replace(trim(left(coalesce(p_quote, ''), 350)), '\s+', ' ', 'g') as text
  )
  select distinct on (d.id) d.id, d.title, c.name, d.office, j.name, d.cne_source_url, p.page_number,
    substr(ch.content, found.start_at, char_length(needle.text))
  from needle
  cross join public.document_chunks ch
  join public.document_pages p on p.id = ch.document_page_id
  join public.documents d on d.id = p.document_id
  join public.candidates c on c.id = d.candidate_id
  join public.jurisdictions j on j.id = d.jurisdiction_id
  cross join lateral (select strpos(lower(ch.content), lower(needle.text)) as start_at) found
  where cardinality(regexp_split_to_array(needle.text, ' ')) between 3 and 24
    and found.start_at > 0
    and (found.start_at = 1 or substr(ch.content, found.start_at - 1, 1) !~ '[[:alnum:]]')
    and substr(ch.content, found.start_at + char_length(needle.text), 1) !~ '[[:alnum:]]'
    and d.consultation_enabled and d.processing_status = 'ready'
    and (p_candidate is null or d.candidate_id = p_candidate)
    and d.cne_source_url ~ '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  order by d.id, p.page_number, ch.chunk_index
  limit 5;
$$;

revoke all on function verifica_private.find_electoral_quote(text, uuid) from public;
grant execute on function verifica_private.find_electoral_quote(text, uuid) to anon, authenticated;

create function public.verify_electoral_quote(p_quote text, p_candidate uuid default null)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security invoker set search_path = ''
as $$
  select * from verifica_private.find_electoral_quote(p_quote, p_candidate);
$$;

revoke all on function public.verify_electoral_quote(text, uuid) from public;
grant execute on function public.verify_electoral_quote(text, uuid) to anon, authenticated;
