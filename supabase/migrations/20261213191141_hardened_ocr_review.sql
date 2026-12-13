alter table public.document_source_uploads
  drop constraint document_source_uploads_status_check,
  add constraint document_source_uploads_status_check
    check (status in ('uploaded', 'linked', 'ocr_pending', 'processing', 'ready', 'failed', 'review_required')),
  add column ocr_pages jsonb not null default '[]'::jsonb
    check (jsonb_typeof(ocr_pages) = 'array' and jsonb_array_length(ocr_pages) <= 160);

comment on column public.document_source_uploads.ocr_pages is
  'Private transcription for administrators. It is never used as official evidence.';
