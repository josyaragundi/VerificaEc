alter table public.documents add column consultation_enabled boolean not null default false;

alter table public.document_chunks add column search_vector tsvector generated always as (
  to_tsvector('spanish', translate(lower(content), 'áéíóúü', 'aeiouu'))
) stored;

create index document_chunks_search_vector_idx on public.document_chunks using gin (search_vector);

create schema if not exists verifica_private;
revoke all on schema verifica_private from public;
grant usage on schema verifica_private to anon, authenticated;

create function verifica_private.search_electoral_evidence(p_question text, p_candidate uuid)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security definer set search_path = ''
as $$
  with terms as (
    select to_tsquery('pg_catalog.spanish', string_agg(quote_literal(term), ' | ')) as query
    from unnest(tsvector_to_array(to_tsvector('pg_catalog.spanish',
      translate(lower(left(coalesce(p_question, ''), 350)), 'áéíóúü', 'aeiouu')
    ))) as words(term)
    where term not in ('candidat', 'document', 'guay', 'habl', 'mencion', 'plan', 'propon', 'propuest')
  ), matches as (
    select d.id as document_id, d.title, c.name as candidate, d.office, j.name as jurisdiction,
      d.cne_source_url as source_url, p.page_number as page, ch.content,
      ts_rank_cd(ch.search_vector, terms.query) as score,
      row_number() over (partition by d.id order by ts_rank_cd(ch.search_vector, terms.query) desc, p.page_number, ch.chunk_index) as source_rank
    from terms
    join public.document_chunks ch on ch.search_vector @@ terms.query
    join public.document_pages p on p.id = ch.document_page_id
    join public.documents d on d.id = p.document_id
    join public.candidates c on c.id = d.candidate_id
    join public.jurisdictions j on j.id = d.jurisdiction_id
    where d.consultation_enabled and d.processing_status = 'ready'
      and (p_candidate is null or d.candidate_id = p_candidate)
      and d.cne_source_url ~ '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  )
  select m.document_id, m.title, m.candidate, m.office, m.jurisdiction, m.source_url, m.page,
    array_to_string((regexp_split_to_array(trim(ts_headline('pg_catalog.spanish', m.content, terms.query,
      'StartSel=⟦, StopSel=⟧, MinWords=10, MaxWords=22, MaxFragments=1')), '\s+'))[1:24], ' ')
  from matches m cross join terms
  where m.source_rank = 1
  order by m.score desc, m.document_id
  limit 5;
$$;

revoke all on function verifica_private.search_electoral_evidence(text, uuid) from public;
grant execute on function verifica_private.search_electoral_evidence(text, uuid) to anon, authenticated;

create function public.search_electoral_evidence(p_question text, p_candidate uuid default null)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security invoker set search_path = ''
as $$
  select * from verifica_private.search_electoral_evidence(p_question, p_candidate);
$$;

create function public.electoral_catalog()
returns table (id uuid, name text, office text, jurisdiction text, document_count bigint)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.name, c.office, j.name, count(d.id)
  from public.documents d
  join public.candidates c on c.id = d.candidate_id
  join public.jurisdictions j on j.id = d.jurisdiction_id
  where d.consultation_enabled and d.processing_status = 'ready'
    and d.cne_source_url ~ '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  group by c.id, c.name, c.office, j.name
  order by c.office, j.name, c.name;
$$;

revoke all on function public.search_electoral_evidence(text, uuid) from public;
revoke all on function public.electoral_catalog() from public;
grant execute on function public.search_electoral_evidence(text, uuid) to anon, authenticated;
grant execute on function public.electoral_catalog() to anon, authenticated;
