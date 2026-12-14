-- El corpus inicial ya tiene páginas y fragmentos indexados. Reactivar su
-- visibilidad permite que el catálogo y el chat recuperen esas fuentes.
update public.documents as document
set consultation_enabled = true
where document.processing_status = 'ready'
  and document.cne_source_url ~
    '^https://backend-apps\.cne\.gob\.ec/vi/api/Catalogos/PlanTrabajo/[0-9]+/[0-9]+/[0-9]+$'
  and exists (
    select 1
    from public.document_pages as page
    join public.document_chunks as chunk on chunk.document_page_id = page.id
    where page.document_id = document.id
  );
