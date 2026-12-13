-- Registro auditable de archivos recibidos desde Administración.
-- Un archivo privado no se publica automáticamente: primero se vincula a un
-- documento del catálogo y después pasa por OCR y revisión.
create table public.document_source_uploads (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  original_name text not null,
  content_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  document_id uuid references public.documents (id) on delete set null,
  status text not null default 'uploaded'
    check (status in ('uploaded', 'linked', 'ocr_pending', 'processing', 'ready', 'failed')),
  uploaded_by uuid references auth.users (id) on delete set null,
  error_message text,
  created_at timestamptz not null default now(),
  linked_at timestamptz,
  processed_at timestamptz
);

create index document_source_uploads_document_id_idx
  on public.document_source_uploads (document_id);
create index document_source_uploads_status_created_at_idx
  on public.document_source_uploads (status, created_at desc);

alter table public.document_source_uploads enable row level security;
revoke all on table public.document_source_uploads from public, anon, authenticated;
grant select, insert, update on table public.document_source_uploads to authenticated;

create policy admin_document_source_uploads_read
  on public.document_source_uploads for select to authenticated
  using (public.is_admin());
create policy admin_document_source_uploads_insert
  on public.document_source_uploads for insert to authenticated
  with check (public.is_admin() and uploaded_by = (select auth.uid()));
create policy admin_document_source_uploads_update
  on public.document_source_uploads for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());
