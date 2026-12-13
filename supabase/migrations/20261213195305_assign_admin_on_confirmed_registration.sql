create table verifica_private.pending_admin_activations (
  email text primary key check (email = lower(btrim(email))),
  created_at timestamptz not null default now()
);

alter table verifica_private.pending_admin_activations enable row level security;
revoke all on verifica_private.pending_admin_activations from public, anon, authenticated;

create function verifica_private.assign_confirmed_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;

  delete from verifica_private.pending_admin_activations
  where email = lower(new.email);

  if found then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('role', 'admin');
  end if;
  return new;
end;
$$;

revoke all on function verifica_private.assign_confirmed_admin() from public, anon, authenticated;

create trigger verificaec_assign_confirmed_admin
before insert or update of email_confirmed_at on auth.users
for each row
when (new.email is not null and new.email_confirmed_at is not null)
execute function verifica_private.assign_confirmed_admin();
