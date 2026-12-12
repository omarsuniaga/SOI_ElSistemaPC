-- policy:exento-institucion_id razón: extensión 1:1 del evento institucional existente, sin ámbito independiente.
create table public.student_withdrawal_details (
  event_id uuid primary key references public.historial_estado_alumno(id) on delete cascade,
  details jsonb not null check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 16384),
  recorded_by uuid not null,
  recorded_at timestamptz not null default now()
);
alter table public.student_withdrawal_details enable row level security;
revoke all on public.student_withdrawal_details from public, anon, authenticated;

-- Un único corte para el cruce. No se envía el archivo de Finanzas a la base.
create function public.student_review_directory()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not soi_security.has_role(array['admin']) then raise exception 'Acceso restringido'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'name',a.nombre_completo,'active',a.activo,
    'instrument',a.instrumento_principal,
    'historical',h.estado='registro_historico','event',h.id,'reason',d.details->>'primary','revision',d.recorded_at
  ) order by a.nombre_completo,a.id),'[]'::jsonb)
  from public.alumnos a
  left join lateral (
    select id,estado from public.historial_estado_alumno
    where alumno_id=a.id order by created_at desc,id desc limit 1
  ) h on a.activo is false
  left join public.student_withdrawal_details d on d.event_id=h.id);
end $$;

create function public.student_withdrawal_history(student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not soi_security.has_role(array['admin']) then raise exception 'Acceso restringido'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'event',h.id,'status',h.estado,'date',h.fecha,'details',d.details,
    'revision',d.recorded_at,'author',d.recorded_by,'legacy',h.motivo
  ) order by h.created_at desc,h.id desc),'[]'::jsonb)
  from public.historial_estado_alumno h left join public.student_withdrawal_details d on d.event_id=h.id
  where h.alumno_id=student);
end $$;

-- Bloquear el alumno y comprobar el episodio para evitar sobrescribir una baja posterior.
create function public.save_student_withdrawal(student uuid, details jsonb,
  deactivate boolean, expected_event uuid, expected_revision timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current_active boolean;
  episode uuid;
  last_state text;
begin
  if not soi_security.has_role(array['admin']) then raise exception 'Acceso restringido'; end if;
  if nullif(trim(details->>'primary'),'') is null or length(details->>'primary') > 120
    or jsonb_typeof(details->'primary') is distinct from 'string'
    or jsonb_typeof(details->'secondary') is distinct from 'array'
    or length(details->>'notes') > 600 or (details->>'date')::date > (now() at time zone 'America/Santo_Domingo')::date
    then raise exception 'Revisa el motivo y la fecha de retiro'; end if;
  select activo into current_active from public.alumnos where id=student for update;
  if not found or current_active is null or current_active is distinct from deactivate then
    raise exception 'El estado cambió. Actualiza la lista'; end if;
  if deactivate then
    -- El disparador institucional crea el evento en esta misma transacción.
    update public.alumnos set activo=false, updated_at=now() where id=student;
  end if;
  select id,estado into episode,last_state from public.historial_estado_alumno
    where alumno_id=student order by created_at desc,id desc limit 1;
  if episode is null or last_state='activo' or (not deactivate and episode is distinct from expected_event)
    or (select recorded_at from public.student_withdrawal_details where event_id=episode)
      is distinct from expected_revision then
    raise exception 'El historial cambió. Actualiza la lista'; end if;
  insert into public.student_withdrawal_details(event_id,details,recorded_by)
    values(episode,details,auth.uid())
    on conflict(event_id) do update set details=excluded.details, recorded_by=excluded.recorded_by, recorded_at=clock_timestamp();
end $$;

revoke all on function public.student_review_directory(), public.student_withdrawal_history(uuid),
  public.save_student_withdrawal(uuid,jsonb,boolean,uuid,timestamptz) from public, anon;
grant execute on function public.student_review_directory(), public.student_withdrawal_history(uuid),
  public.save_student_withdrawal(uuid,jsonb,boolean,uuid,timestamptz) to authenticated;

-- La fecha del evento es la del registro. No es una fecha de retiro ni de ingreso.
-- Comparación conservadora que también bloquea nombres con apellidos invertidos.
create function public.historical_name_key(input_name text) returns text
language sql immutable strict set search_path = '' as $$
  select string_agg(part, ' ' order by part collate "C")
  from regexp_split_to_table(translate(lower(normalize(input_name, NFC)),
    'áéíóúüàèìòùâêîôûäëïöç','aeiouuaeiouaeiouaeioc'), '[^a-zñ]+') as part
  where part <> ''
$$;
revoke all on function public.historical_name_key(text) from public, anon, authenticated;

create function public.register_historical_student(
  full_name text, evidence text, participation_year integer, instrument text,
  origin text, verified boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  clean_name text := trim(regexp_replace(full_name, '[[:space:]]+', ' ', 'g'));
  name_key text := public.historical_name_key(clean_name);
begin
  if not soi_security.has_role(array['admin']) then raise exception 'Acceso restringido'; end if;
  if verified is not true or origin is null or origin not in ('Finanzas','Archivo institucional')
    or coalesce(length(trim(evidence)),0) not between 5 and 180
    or length(clean_name) > 150 or clean_name ~ '[0-9<>@]' or coalesce(position(' ' in name_key),0)=0
    or length(instrument)>80
    or participation_year < 1900 or participation_year > extract(year from now() at time zone 'America/Santo_Domingo')
    then raise exception 'Verifica nombre completo, referencia y participación histórica'; end if;

  -- Serializa solamente el breve tramo de comprobación e inserción con otras altas.
  lock table public.alumnos in share row exclusive mode;
  if exists(select from public.alumnos a where public.historical_name_key(a.nombre_completo)=name_key)
    then raise exception 'Ya existe un nombre equivalente. Revisa el expediente antes de continuar.'; end if;
  insert into public.alumnos(nombre_completo,activo,estado_academico,fecha_ingreso,nivel_actual,nivel,instrumento_principal)
    values(clean_name,false,'retirado',null,null,'sin_registro',nullif(trim(instrument),''))
    returning id into new_id;
  insert into public.historial_estado_alumno(alumno_id,estado,motivo,registrado_por,fecha)
    values(new_id,'registro_historico',
      concat('Registro histórico · ',origin,' · ',trim(evidence),
        case when participation_year is not null then ' · Participación en ' || participation_year end),
      auth.uid(),(now() at time zone 'America/Santo_Domingo')::date);
  return new_id;
end $$;
revoke all on function public.register_historical_student(text,text,integer,text,text,boolean) from public, anon;
grant execute on function public.register_historical_student(text,text,integer,text,text,boolean) to authenticated;
