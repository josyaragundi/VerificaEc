-- Ordenar por términos distintos antes de contar repeticiones de una misma palabra.
create or replace function verifica_private.search_electoral_evidence(p_question text, p_candidate uuid)
returns table (
  document_id uuid, title text, candidate text, office text, jurisdiction text,
  source_url text, page integer, excerpt text
)
language sql stable security definer set search_path = ''
as $$
  with terms as (
    select string_agg(quote_literal(term), ' | ')::tsquery as query, array_agg(term) as lexemes
    from unnest(tsvector_to_array(to_tsvector('pg_catalog.spanish',
      translate(lower(left(coalesce(p_question, ''), 350)), 'áéíóúü', 'aeiouu')
    ))) as words(term)
    where term not in ('candidat', 'document', 'guay', 'habl', 'mencion', 'plan', 'propon', 'propuest')
  ), matches as (
    select d.id as document_id, d.title, c.name as candidate, d.office, j.name as jurisdiction,
      d.cne_source_url as source_url, p.page_number as page, ch.content,
      ranked.coverage, ts_rank_cd(ch.search_vector, terms.query) as score,
      row_number() over (partition by d.id order by ranked.coverage desc, ts_rank_cd(ch.search_vector, terms.query) desc, p.page_number, ch.chunk_index) as source_rank
    from terms
    join public.document_chunks ch on ch.search_vector @@ terms.query
    cross join lateral (
      select count(*) as coverage
      from unnest(tsvector_to_array(ch.search_vector)) as t(term)
      where t.term = any(terms.lexemes)
    ) ranked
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
    order by m.coverage desc, m.score desc, m.document_id
    limit 5
  )
  -- Seleccionar hasta 48 palabras contiguas del original, con puntuación y cifras intactas.
  select m.document_id, m.title, m.candidate, m.office, m.jurisdiction, m.source_url, m.page,
    array_to_string(m.words[best.pos:best.pos + 47], ' ')
  from top_matches m cross join terms
  cross join lateral (
    with hits as materialized (
      select i, lexeme
      from generate_subscripts(m.words, 1) as word(i)
      cross join lateral unnest(tsvector_to_array(to_tsvector('pg_catalog.spanish',
        translate(lower(m.words[i]), 'áéíóúü', 'aeiouu')))) as terms_in_word(lexeme)
      where lexeme = any(terms.lexemes)
    )
    select pos
    from generate_series(1, greatest(1, cardinality(m.words) - 47)) as starts(pos)
    left join hits on hits.i between pos and pos + 47
    group by pos
    order by count(distinct hits.lexeme) desc, count(hits.i) desc,
      abs(pos + 23.5 - avg(hits.i)), pos
    limit 1
  ) best
  order by m.coverage desc, m.score desc, m.document_id;
$$;
