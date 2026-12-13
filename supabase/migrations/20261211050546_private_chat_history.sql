-- Solo el propietario puede leer, renombrar y eliminar su historial.
-- Los turnos se guardan completos en una transacción, incluidas sus citas.
alter table public.conversations
  add column title text not null default 'Nueva conversación'
    check (length(btrim(title)) between 1 and 100),
  add column updated_at timestamptz not null default now();
create index conversations_recent_idx on public.conversations (user_id, updated_at desc, id);

alter table public.messages
  add column turn_id uuid,
  add column position integer,
  add column snapshot jsonb,
  add unique (conversation_id, turn_id, role),
  add unique (conversation_id, position);

grant update (title), delete on public.conversations to authenticated;
create policy conversations_rename_own on public.conversations
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy conversations_delete_own on public.conversations
  for delete to authenticated using (user_id = (select auth.uid()));

-- La función privilegiada no está expuesta a PostgREST. El ID esperado
-- impide guardar en otra cuenta si cambia la sesión entre dos pestañas.
create function verifica_private.save_chat_turns(
  p_owner uuid, p_chat uuid, p_create boolean, p_turns jsonb
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  t jsonb;
  passage jsonb;
  seq integer;
  turn_key uuid;
  answer_id uuid;
  page_id uuid;
  chunk_id uuid;
  question text;
  reply jsonb;
begin
  if owner_id is null or owner_id is distinct from p_owner or
     coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise insufficient_privilege;
  end if;
  if p_chat is null or jsonb_typeof(p_turns) is distinct from 'array'
    or jsonb_array_length(p_turns) not between 1 and 100
    or octet_length(p_turns::text) > 2097152 then
    raise exception 'invalid_batch' using errcode = '22023';
  end if;
  if p_create then
    insert into public.users(id) values (owner_id) on conflict (id) do nothing;
    perform 1 from public.users where id = owner_id for update;
    if (select count(*) from public.conversations where user_id = owner_id) >= 200
       and not exists (select 1 from public.conversations where id = p_chat and user_id = owner_id) then
      raise exception 'history_limit';
    end if;
    insert into public.conversations(id, user_id, title)
      values (p_chat, owner_id, left(btrim(p_turns->0->>'question'), 100))
      on conflict (id) do nothing;
  end if;
  perform 1 from public.conversations where id = p_chat and user_id = owner_id for update;
  if not found then raise insufficient_privilege; end if;
  select coalesce(max(position), 0) into seq from public.messages where conversation_id = p_chat;
  for t in select value from jsonb_array_elements(p_turns) loop
    turn_key := (t->>'id')::uuid;
    question := btrim(t->>'question');
    reply := t->'reply';
    if turn_key is null or coalesce(length(question),0) not between 2 and 350
       or octet_length(t::text) > 65536 or coalesce(t->>'mode','') not in ('chat','quote','claim')
       or coalesce(reply->>'mode','') not in ('ai','guide','extract','unknown')
       or jsonb_typeof(reply->'passages') is distinct from 'array'
       or jsonb_array_length(reply->'passages') > 10
       or jsonb_typeof(reply->'points') is distinct from 'array'
       or jsonb_typeof(reply->'suggestions') is distinct from 'array'
       or jsonb_typeof(reply->'message') is distinct from 'string' then
      raise exception 'invalid_turn' using errcode = '22023';
    end if;
    -- Una respuesta perdida por la red se puede reenviar sin duplicarla.
    if exists(select 1 from public.messages where conversation_id = p_chat and turn_id = turn_key) then
      continue;
    end if;
    if seq >= 200 then raise exception 'chat_limit'; end if;
    insert into public.messages(conversation_id, turn_id, position, role, content)
      values (p_chat, turn_key, seq+1, 'user', question);
    insert into public.messages(conversation_id, turn_id, position, role, content, snapshot)
      values (p_chat, turn_key, seq+2, 'assistant',
        concat_ws(E'\n', reply->>'lead',
          (select string_agg(pt->>'text', E'\n') from jsonb_array_elements(reply->'points') pt),
          reply->>'message'), t - 'question' - 'id')
      returning id into answer_id;
    for passage in select value from jsonb_array_elements(reply->'passages') loop
      -- Resolver la página desde el documento publicado. Las URL y los
      -- fragmentos enviados por el navegador no son fuentes de confianza.
      select pg.id, ch.id into page_id, chunk_id
      from public.document_pages pg
      join public.documents d on d.id = pg.document_id
      join public.candidates c on c.id = d.candidate_id
      join public.document_chunks ch on ch.document_page_id = pg.id
      where pg.document_id = (passage->>'documentId')::uuid
        and pg.page_number = (passage->>'page')::integer
        and d.consultation_enabled and d.processing_status = 'ready'
        and c.name = passage->>'candidate'
        and d.cne_source_url || '#page=' || pg.page_number = passage->>'sourceUrl'
        and length(btrim(passage->>'excerpt')) between 1 and 4096
        and strpos(lower(regexp_replace(ch.content, '\s+', ' ', 'g')), lower(passage->>'excerpt')) > 0
      order by ch.chunk_index limit 1;
      if not found then raise exception 'invalid_source' using errcode = '22023'; end if;
      insert into public.citations(message_id,document_page_id,document_chunk_id,excerpt)
        values (answer_id,page_id,chunk_id,passage->>'excerpt');
    end loop;
    seq := seq+2;
  end loop;
  update public.conversations set updated_at = clock_timestamp()
    where id = p_chat and user_id = owner_id;
end;
$$;
revoke all on function verifica_private.save_chat_turns(uuid,uuid,boolean,jsonb) from public, anon;
grant execute on function verifica_private.save_chat_turns(uuid,uuid,boolean,jsonb) to authenticated;

create function public.save_chat_turns(p_owner uuid, p_chat uuid, p_create boolean, p_turns jsonb)
returns void language sql security invoker set search_path = ''
as $$
  select verifica_private.save_chat_turns(p_owner,p_chat,p_create,p_turns);
$$;
revoke all on function public.save_chat_turns(uuid,uuid,boolean,jsonb) from public, anon;
grant execute on function public.save_chat_turns(uuid,uuid,boolean,jsonb) to authenticated;
