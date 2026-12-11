-- Docencia compartida (titular + suplente): la sesión es de la clase, no del maestro.
-- Si cualquiera de los dos la registra, queda cubierta para ambos. El suplente nunca arrastra deuda.
-- Si nadie registra, la deuda es del titular (o del maestro del horario).
-- Aplicada en producción el 2026-12-11. Rollback: docs/planning/rollback_fn_estado_asistencia_maestro_20261211.sql

CREATE OR REPLACE FUNCTION public.fn_estado_asistencia_maestro(p_maestro_id uuid, p_desde date, p_hasta date)
 RETURNS TABLE(fecha date, clase_id uuid, clase_nombre text, maestro_id uuid, hora_inicio time without time zone, hora_fin time without time zone, sesion_id uuid, estado text, dias_atraso integer, asistencia_completa boolean, cubierta_emergente boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_maestro_id uuid;
  v_es_admin boolean := COALESCE(public.is_admin(), false) OR COALESCE(auth.jwt()->>'role','') = 'service_role';
  v_periodo record;
  v_desde date;
  v_hasta date;
  v_now_local timestamp := now() AT TIME ZONE 'America/Santo_Domingo';
  v_hoy date := v_now_local::date;
  v_ahora time := v_now_local::time;
BEGIN
  IF p_maestro_id IS NULL OR p_desde IS NULL OR p_hasta IS NULL OR p_desde > p_hasta THEN
    RAISE EXCEPTION 'Maestro y rango de fechas válidos son requeridos';
  END IF;

  IF p_hasta - p_desde > 93 THEN
    RAISE EXCEPTION 'El rango máximo de consulta es 93 días';
  END IF;

  SELECT m.id INTO v_actor_maestro_id
  FROM public.maestros m
  WHERE m.user_id = auth.uid()
  LIMIT 1;

  IF NOT v_es_admin AND v_actor_maestro_id IS DISTINCT FROM p_maestro_id THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este maestro';
  END IF;

  SELECT p.fecha_inicio, p.fecha_fin INTO v_periodo
  FROM public.periodos p
  WHERE p.activo = true AND COALESCE(p.cerrado, false) = false
  ORDER BY p.fecha_inicio DESC
  LIMIT 1;

  v_desde := p_desde;
  v_hasta := p_hasta;
  IF FOUND THEN
    v_desde := GREATEST(v_desde, v_periodo.fecha_inicio);
    v_hasta := LEAST(v_hasta, v_periodo.fecha_fin);
  END IF;
  IF v_desde > v_hasta THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH fechas AS (
    SELECT d::date AS fecha
    FROM generate_series(v_desde, v_hasta, interval '1 day') AS d
    WHERE public.fn_es_dia_lectivo(d::date)
  ), programadas AS (
    SELECT
      f.fecha,
      c.id AS clase_id,
      c.nombre AS clase_nombre,
      p_maestro_id AS maestro_id,
      h.hora_inicio,
      h.hora_fin
    FROM fechas f
    JOIN public.clase_horarios h
      ON lower(trim(h.dia)) = CASE extract(dow FROM f.fecha)
        WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
        WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
        WHEN 6 THEN 'sábado'
      END
    JOIN public.clases c ON c.id = h.clase_id
    WHERE COALESCE(c.activo, true)
      AND (
        (f.fecha >= COALESCE(c.fecha_inicio,(c.created_at AT TIME ZONE 'America/Santo_Domingo')::date,'-infinity'::date)
         AND f.fecha >= COALESCE(h.vigente_desde,(h.created_at AT TIME ZONE 'America/Santo_Domingo')::date,'-infinity'::date)
         AND (h.vigente_hasta IS NULL OR f.fecha <= h.vigente_hasta))
        -- Docencia compartida: cuenta la sesión registrada por cualquier docente de la clase.
        OR EXISTS (SELECT 1 FROM public.sesiones_clase actual WHERE actual.clase_id=c.id
          AND actual.fecha=f.fecha AND actual.borrador=false AND actual.estado IN ('registrada','cerrada'))
      )
      AND (
        c.maestro_principal_id = p_maestro_id
        OR c.maestro_id = p_maestro_id
        OR h.maestro_id = p_maestro_id
        -- Docencia compartida: el suplente nunca arrastra deuda. La clase solo
        -- le aparece (como registrada) cuando alguien del equipo la registró.
        OR (c.maestro_suplente_id = p_maestro_id AND EXISTS (
              SELECT 1 FROM public.sesiones_clase cub
              WHERE cub.clase_id = c.id AND cub.fecha = f.fecha
                AND NOT COALESCE(cub.borrador, false)
                AND (cub.estado IN ('registrada','cerrada')
                     OR EXISTS (SELECT 1 FROM public.asistencias ax WHERE ax.sesion_clase_id = cub.id))))
      )
  ), evaluadas AS (
    SELECT
      p.*,
      s.id AS sesion_id,
      s.estado AS sesion_estado,
      s.borrador,
      s.emergente_id,
      s.asistencia AS asistencia_json,
      COALESCE(a.total, 0) AS total_marcas,
      (inst.id IS NOT NULL) AS cubierta_institucional
    FROM programadas p
    LEFT JOIN LATERAL (
      SELECT sc.*
      FROM public.sesiones_clase sc
      -- Docencia compartida: la sesión es de la clase, no del maestro que la abrió.
      WHERE sc.clase_id = p.clase_id
        AND sc.fecha = p.fecha
      ORDER BY
        CASE WHEN sc.estado IN ('registrada', 'cerrada') AND NOT COALESCE(sc.borrador, false) THEN 0 ELSE 1 END,
        sc.updated_at DESC NULLS LAST,
        sc.created_at DESC NULLS LAST
      LIMIT 1
    ) s ON true
    LEFT JOIN LATERAL (
      SELECT count(*)::integer AS total
      FROM public.asistencias a
      WHERE a.sesion_clase_id = s.id
    ) a ON true
    -- Actividad especial institucional ese día (clase_id NULL, cualquier
    -- maestro creador): cubre a TODAS las clases regulares programadas,
    -- no solo a las del maestro que la creó.
    LEFT JOIN LATERAL (
      SELECT sc2.id
      FROM public.sesiones_clase sc2
      WHERE sc2.clase_id IS NULL
        AND sc2.alcance_tipo = 'institucion'
        AND sc2.fecha = p.fecha
        AND sc2.estado IN ('registrada', 'cerrada')
        AND NOT COALESCE(sc2.borrador, false)
      LIMIT 1
    ) inst ON true
  )
  SELECT
    e.fecha,
    e.clase_id,
    e.clase_nombre,
    e.maestro_id,
    e.hora_inicio,
    e.hora_fin,
    e.sesion_id,
    CASE
      WHEN EXISTS (
    SELECT 1 FROM public.calendario_afectaciones_clase a
    JOIN public.calendario_institucional c ON c.id = a.evento_id
    WHERE a.clase_id=e.clase_id AND a.fecha=e.fecha AND a.vigente
      AND c.estado = 'aprobado' AND a.tipo_afectacion IN ('suspendida','sustituida')
  ) THEN 'exonerada'
  WHEN EXISTS (SELECT 1 FROM public.registro_exoneraciones x WHERE x.clase_id=e.clase_id AND x.maestro_id=e.maestro_id
        AND x.fecha=e.fecha AND x.revocado_en IS NULL AND x.alcance IN ('asistencia','ambos')) THEN 'exonerada'
      WHEN e.emergente_id IS NOT NULL OR e.cubierta_institucional THEN 'cubierta_emergente'
      WHEN e.sesion_id IS NOT NULL
        AND NOT COALESCE(e.borrador, false)
        AND (
          e.sesion_estado IN ('registrada', 'cerrada')
          OR e.total_marcas > 0
          OR (jsonb_typeof(e.asistencia_json) = 'array' AND jsonb_array_length(e.asistencia_json) > 0)
        ) THEN 'registrada'
      WHEN e.fecha > v_hoy
        OR (e.fecha = v_hoy AND v_ahora < e.hora_fin) THEN 'futura'
      WHEN e.fecha >= v_hoy - 7 THEN 'pendiente'
      ELSE 'vencida'
    END AS estado,
    GREATEST(v_hoy - e.fecha, 0)::integer AS dias_atraso,
    e.sesion_id IS NOT NULL
      AND NOT COALESCE(e.borrador, false)
      AND (
        e.sesion_estado IN ('registrada', 'cerrada')
        OR e.total_marcas > 0
        OR (jsonb_typeof(e.asistencia_json) = 'array' AND jsonb_array_length(e.asistencia_json) > 0)
      ) AS asistencia_completa,
    (e.emergente_id IS NOT NULL OR e.cubierta_institucional) AS cubierta_emergente
  FROM evaluadas e
  ORDER BY e.fecha, e.hora_inicio, e.clase_nombre;
END;
$function$
;
