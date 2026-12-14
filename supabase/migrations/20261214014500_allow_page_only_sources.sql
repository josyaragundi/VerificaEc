-- Las fuentes con página oficial pero sin PDF directo también forman parte del
-- catálogo consultable cuando el administrador cargó una copia local.
create or replace function public.electoral_catalog()
returns table (id uuid, name text, office text, jurisdiction text, document_count bigint)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.name, c.office, j.name, count(d.id)
  from public.documents d
  join public.candidates c on c.id = d.candidate_id
  join public.jurisdictions j on j.id = d.jurisdiction_id
  where d.consultation_enabled and d.processing_status = 'ready'
    and d.official_source_page_url ~* '^https://([a-z0-9-]+\\.)*cne\\.gob\\.ec(/|$)'
  group by c.id, c.name, c.office, j.name
  order by c.office, j.name, c.name;
$$;

create or replace function verifica_private.plan_coverage()
returns table (candidate_id uuid, source_url text, pages integer[])
language sql stable security definer set search_path = ''
as $$
  select d.candidate_id, d.cne_source_url, array_agg(distinct p.page_number order by p.page_number)
  from public.documents d
  join public.document_pages p on p.document_id = d.id
  where d.consultation_enabled and d.processing_status = 'ready'
    and d.official_source_page_url ~* '^https://([a-z0-9-]+\\.)*cne\\.gob\\.ec(/|$)'
    and exists (select 1 from public.document_chunks ch where ch.document_page_id = p.id)
  group by d.candidate_id, d.cne_source_url;
$$;

create or replace function verifica_private.search_electoral_evidence(p_question text, p_candidate uuid)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security definer set search_path = ''
as $$
  with terms as (
    select string_agg(quote_literal(term), ' | ')::tsquery as query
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
      and d.official_source_page_url ~* '^https://([a-z0-9-]+\\.)*cne\\.gob\\.ec(/|$)'
  ), top_matches as materialized (
    select m.*, regexp_split_to_array(trim(m.content), '\\s+') as words
    from matches m
    where m.source_rank = 1
    order by m.score desc, m.document_id
    limit 5
  )
  select m.document_id, m.title, m.candidate, m.office, m.jurisdiction, m.source_url, m.page,
    array_to_string(m.words[best.pos:best.pos + 47], ' ')
  from top_matches m cross join terms
  cross join lateral (
    select pos
    from (
      select pos, count(*) filter (where hit) over span as hits,
        avg(pos) filter (where hit) over span as center
      from (
        select i as pos, to_tsvector('pg_catalog.spanish',
          translate(lower(m.words[i]), 'áéíóúü', 'aeiouu')) @@ terms.query as hit
        from generate_subscripts(m.words, 1) as word(i)
      ) marked
      window span as (order by pos rows between current row and 47 following)
    ) windows
    where pos <= greatest(1, cardinality(m.words) - 47)
    order by hits desc, abs(pos + 23.5 - center), pos
    limit 1
  ) best
  order by m.score desc, m.document_id;
$$;

create or replace function verifica_private.search_electoral_semantic(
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
      and d.official_source_page_url ~* '^https://([a-z0-9-]+\\.)*cne\\.gob\\.ec(/|$)'
  )
  select id, title, candidate, office, jurisdiction, cne_source_url, page_number,
    array_to_string((regexp_split_to_array(trim(content), '\\s+'))[1:48], ' ')
  from ranked
  where candidate_rank = 1 and distance <= 0.50
  order by distance, id
  limit 5;
$$;
