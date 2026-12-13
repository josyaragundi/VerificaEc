-- Solo los números de página de planes publicados, sin exponer las tablas de texto.
create function verifica_private.plan_coverage()
returns table (candidate_id uuid, source_url text, pages integer[])
language sql stable security definer set search_path = ''
as $$
  select d.candidate_id, d.cne_source_url, array_agg(distinct p.page_number order by p.page_number)
  from public.documents d
  join public.document_pages p on p.document_id = d.id
  where d.consultation_enabled and d.processing_status = 'ready'
    and d.cne_source_url ~ '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
    and exists (select 1 from public.document_chunks ch where ch.document_page_id = p.id)
  group by d.candidate_id, d.cne_source_url;
$$;

revoke all on function verifica_private.plan_coverage() from public;
grant execute on function verifica_private.plan_coverage() to anon, authenticated;

create function public.electoral_catalog_with_coverage()
returns table (
  id uuid, name text, office text, jurisdiction text, document_count bigint, plans jsonb
)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.name, c.office, c.jurisdiction, c.document_count,
    jsonb_agg(jsonb_build_object('sourceUrl', p.source_url, 'pages', p.pages) order by p.source_url)
  from public.electoral_catalog() c
  join verifica_private.plan_coverage() p on p.candidate_id = c.id
  group by c.id, c.name, c.office, c.jurisdiction, c.document_count
  order by c.office, c.jurisdiction, c.name;
$$;

revoke all on function public.electoral_catalog_with_coverage() from public;
grant execute on function public.electoral_catalog_with_coverage() to anon, authenticated;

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
      and d.cne_source_url ~ '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  ), top_matches as materialized (
    select m.*, regexp_split_to_array(trim(m.content), '\s+') as words
    from matches m
    where m.source_rank = 1
    order by m.score desc, m.document_id
    limit 5
  )
  -- Seleccionar hasta 48 palabras contiguas del original, con puntuación y cifras intactas.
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
