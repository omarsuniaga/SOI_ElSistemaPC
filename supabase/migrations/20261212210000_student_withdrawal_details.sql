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
    'event',h.id,'reason',d.details->>'primary','revision',d.recorded_at
  ) order by a.nombre_completo,a.id),'[]'::jsonb)
  from public.alumnos a
  left join lateral (
    select id from public.historial_estado_alumno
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
