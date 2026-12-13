-- Prueba transaccional de aislamiento. Requiere al menos un plan publicado.
begin;
do $test$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  chat uuid := gen_random_uuid();
  answer uuid;
  turn jsonb;
  evidence jsonb;
begin
  insert into auth.users(id) values (a),(b);
  select jsonb_build_object('documentId',document_id,'page',page,'candidate',candidate,
    'office',office,'title',title,'jurisdiction',jurisdiction,'excerpt',excerpt,
    'sourceUrl',source_url || '#page=' || page)
    into strict evidence from public.search_electoral_evidence('transporte',null) limit 1;
  turn := jsonb_build_array(jsonb_build_object(
    'id',gen_random_uuid(),'question','¿Qué plantean sobre transporte?','mode','chat',
    'reply',jsonb_build_object('mode','extract','message','Prueba','points','[]'::jsonb,
      'passages',jsonb_build_array(evidence),'suggestions','[]'::jsonb)));
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  perform public.save_chat_turns(a,chat,true,turn);
  perform public.save_chat_turns(a,chat,true,turn);
  if (select count(*) from public.messages where conversation_id=chat) <> 2 then raise exception 'retry'; end if;
  select id into strict answer from public.messages where conversation_id=chat and role='assistant';
  if not exists (select 1 from public.citations where message_id=answer) then raise exception 'citation'; end if;
  update public.conversations set title='Prueba' where id=chat;
  if not found then raise exception 'rename'; end if;
  begin
    perform public.save_chat_turns(a,chat,false,jsonb_set(jsonb_set(turn,'{0,id}',to_jsonb(gen_random_uuid())),
      '{0,reply,passages,0,sourceUrl}','"https://example.invalid/"'));
    raise exception 'bad link accepted';
  exception when invalid_parameter_value then null; end;
  if (select count(*) from public.messages where conversation_id=chat) <> 2 then raise exception 'partial'; end if;
  perform public.save_chat_turns(a,chat,false,jsonb_set(turn,'{0,id}',to_jsonb(gen_random_uuid())));
  if (select count(*) from public.messages where conversation_id=chat) <> 4 then raise exception 'append'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
  if exists(select 1 from public.conversations where id=chat)
    or exists(select 1 from public.messages where conversation_id=chat)
    or exists(select 1 from public.citations where message_id=answer) then raise exception 'read'; end if;
  update public.conversations set title='Otro' where id=chat;
  if found then raise exception 'rename other'; end if;
  delete from public.conversations where id=chat;
  if found then raise exception 'delete other'; end if;
  begin
    perform public.save_chat_turns(b,chat,false,turn);
    raise exception 'append other';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_chat_turns(a,chat,true,turn);
    raise exception 'impersonation';
  exception when insufficient_privilege then null; end;
  set local role anon;
  begin
    perform public.save_chat_turns(b,chat,true,turn);
    raise exception 'anon';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  delete from public.conversations where id=chat;
  if not found then raise exception 'delete'; end if;
  reset role;
  if exists(select 1 from public.messages where conversation_id=chat)
    or exists(select 1 from public.citations where message_id=answer) then raise exception 'cascade'; end if;
end;
$test$;
select 'ok' as private_history;
rollback;
