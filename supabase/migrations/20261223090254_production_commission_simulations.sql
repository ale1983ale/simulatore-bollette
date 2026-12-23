create table private.production_commission_simulations (
  id uuid primary key default gen_random_uuid(),
  admin_id bigint references public.admin_users(id) on delete cascade,
  agent_id bigint references public.agents(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  entries jsonb not null check (jsonb_typeof(entries) = 'array'),
  contract_count bigint not null check (contract_count > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((admin_id is not null) <> (agent_id is not null))
);
alter table private.production_commission_simulations enable row level security;
revoke all on private.production_commission_simulations from public, anon, authenticated;
create unique index production_commission_simulations_admin_name on private.production_commission_simulations(admin_id, lower(name)) where admin_id is not null;
create unique index production_commission_simulations_agent_name on private.production_commission_simulations(agent_id, lower(name)) where agent_id is not null;

create or replace function public.production_commission_simulation(
  p_session_token text, p_kind text, p_action text, p_id uuid default null,
  p_name text default null, p_entries jsonb default null, p_expected_updated_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_admin bigint;
  v_agent bigint;
  v_name text;
  v_entry jsonb;
  v_count bigint := 0;
  v_result jsonb;
  v_row private.production_commission_simulations%rowtype;
begin
  if p_kind = 'admin' then
    v_admin := private.admin_session_user(p_session_token,false);
    if not exists (select 1 from public.admin_users a where a.id = v_admin
      and (a.role = 'super_admin' or 'provvigioni' = any(a.dashboard_tabs))) then
      raise exception 'Accesso alle provvigioni non abilitato';
    end if;
  elsif p_kind = 'agent' then
    v_agent := private.agent_session_user(p_session_token);
    if not exists (select 1 from public.agents a where a.id = v_agent and a.provvigioni_visible is true) then
      raise exception 'Accesso alle provvigioni non abilitato';
    end if;
  else
    raise exception 'Tipo di sessione non valido';
  end if;

  if p_action = 'list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'updated_at',s.updated_at,'contract_count',s.contract_count) order by s.updated_at desc, s.id), '[]'::jsonb)
      into v_result
      from private.production_commission_simulations s
      where (s.admin_id = v_admin or s.agent_id = v_agent);
    return v_result;
  elsif p_action = 'open' then
    select * into v_row from private.production_commission_simulations s
      where s.id = p_id and (s.admin_id = v_admin or s.agent_id = v_agent);
    if not found then raise exception 'Simulazione non trovata'; end if;
    return jsonb_build_object('id',v_row.id,'name',v_row.name,'updated_at',v_row.updated_at,'contract_count',v_row.contract_count,'entries',v_row.entries);
  elsif p_action <> 'save' or p_action is null then
    raise exception 'Azione non valida';
  end if;

  v_name := btrim(coalesce(p_name,''));
  if char_length(v_name) not between 1 and 120 then raise exception 'Inserisci un nome valido (max 120 caratteri)'; end if;
  if p_entries is null or jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'Configurazioni non valide'; end if;
  if jsonb_array_length(p_entries) not between 1 and 5000 or octet_length(p_entries::text) > 2000000 then
    raise exception 'La simulazione deve contenere da 1 a 5.000 configurazioni';
  end if;
  for v_entry in select value from jsonb_array_elements(p_entries) loop
    if jsonb_typeof(v_entry) is distinct from 'object'
      or coalesce(v_entry->>'commodity','') not in ('Energia','Gas')
      or coalesce(v_entry->>'offer','') not in ('STANDARD','UNICA','SPECIAL')
      or coalesce(v_entry->>'customer','') not in ('DOMESTICO','BUSINESS')
      or jsonb_typeof(v_entry->'fixedBonus') is distinct from 'boolean'
      or jsonb_typeof(v_entry->'quantity') is distinct from 'number'
      or jsonb_typeof(v_entry->'consumption') is distinct from 'number'
      or jsonb_typeof(v_entry->'gettone') is distinct from 'number'
      or jsonb_typeof(v_entry->'rid') is distinct from 'number'
      or jsonb_typeof(v_entry->'recurring') is distinct from 'number'
      then raise exception 'Configurazione non valida'; end if;
    if (v_entry->>'quantity')::numeric not between 1 and 10000
      or (v_entry->>'quantity')::numeric <> trunc((v_entry->>'quantity')::numeric)
      or (v_entry->>'consumption')::numeric <= 0
      or (v_entry->>'gettone')::numeric < 0
      or (v_entry->>'rid')::numeric < 0
      or (v_entry->>'recurring')::numeric < 0 then raise exception 'Valori della configurazione non validi'; end if;
    v_count := v_count + (v_entry->>'quantity')::numeric::bigint;
  end loop;

  if p_id is null then
    insert into private.production_commission_simulations(admin_id,agent_id,name,entries,contract_count)
    values(v_admin,v_agent,v_name,p_entries,v_count) returning * into v_row;
  else
    update private.production_commission_simulations s
       set name = v_name, entries = p_entries, contract_count = v_count, updated_at = clock_timestamp()
     where s.id = p_id and (s.admin_id = v_admin or s.agent_id = v_agent) and s.updated_at = p_expected_updated_at
     returning * into v_row;
    if not found then raise exception 'Simulazione non disponibile o modificata altrove: riaprila prima di salvare'; end if;
  end if;
  return jsonb_build_object('id',v_row.id,'name',v_row.name,'updated_at',v_row.updated_at,'contract_count',v_row.contract_count);
exception when unique_violation then
  raise exception 'Esiste già una simulazione con questo nome: scegli un altro nome oppure apri quella esistente';
end;
$function$;
revoke all on function public.production_commission_simulation(text,text,text,uuid,text,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.production_commission_simulation(text,text,text,uuid,text,jsonb,timestamptz) to anon, authenticated;
notify pgrst, 'reload schema';