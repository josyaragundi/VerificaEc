-- Administración explícita mediante app_metadata (nunca user_metadata, que el usuario puede modificar).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

insert into storage.buckets (id, name, public)
values ('source-documents', 'source-documents', false)
on conflict (id) do nothing;

create policy admin_source_documents_read on storage.objects
for select to authenticated using (bucket_id = 'source-documents' and public.is_admin());
create policy admin_source_documents_insert on storage.objects
for insert to authenticated with check (bucket_id = 'source-documents' and public.is_admin());
create policy admin_source_documents_update on storage.objects
for update to authenticated using (bucket_id = 'source-documents' and public.is_admin())
with check (bucket_id = 'source-documents' and public.is_admin());
create policy admin_source_documents_delete on storage.objects
for delete to authenticated using (bucket_id = 'source-documents' and public.is_admin());

create policy admin_documents_insert on public.documents for insert to authenticated
with check (public.is_admin());
create policy admin_documents_update on public.documents for update to authenticated
using (public.is_admin()) with check (public.is_admin());
create policy admin_documents_delete on public.documents for delete to authenticated
using (public.is_admin());
