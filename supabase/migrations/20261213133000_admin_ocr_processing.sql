-- El OCR automático se ejecuta con la sesión del administrador y solo puede
-- escribir páginas y fragmentos de documentos ya registrados.
grant select, insert, update, delete on table public.document_pages, public.document_chunks to authenticated;

create policy admin_document_pages_read on public.document_pages
  for select to authenticated using (public.is_admin());
create policy admin_document_pages_insert on public.document_pages
  for insert to authenticated with check (public.is_admin());
create policy admin_document_pages_update on public.document_pages
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_document_pages_delete on public.document_pages
  for delete to authenticated using (public.is_admin());

create policy admin_document_chunks_read on public.document_chunks
  for select to authenticated using (public.is_admin());
create policy admin_document_chunks_insert on public.document_chunks
  for insert to authenticated with check (public.is_admin());
create policy admin_document_chunks_update on public.document_chunks
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_document_chunks_delete on public.document_chunks
  for delete to authenticated using (public.is_admin());
