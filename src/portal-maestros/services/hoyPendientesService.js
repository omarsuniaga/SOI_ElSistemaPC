/**
 * hoyPendientesService.js
 *
 * Lógica pura (sin DOM ni red) de la vista "Hoy y pendientes":
 *   - separar las clases del maestro en propias y suplencias,
 *   - construir la lista de clases pendientes de registrar a partir de la
 *     RPC canónica `fn_estado_asistencia_maestro` (misma fuente que el
 *     Calendario y el panel Admin),
 *   - decidir qué suplencias de hoy están "por cubrir".
 *
 * Docencia compartida (11-dic-2026): la sesión es de la clase. Si el titular
 * o el suplente la registra, queda cubierta para ambos; el suplente nunca
 * arrastra deuda. Por eso la RPC no devuelve pendientes de suplencia y aquí
 * no hace falta filtrarlos.
 */

import { resolverPertenenciaClase } from './suplenciaService.js'

export const ESTADOS_PENDIENTES = new Set(['pendiente', 'vencida'])
export const DIAS_VENTANA_PENDIENTES = 60 // la RPC acepta como máximo 93
export const TAMANO_PAGINA_PENDIENTES = 15

/** 'YYYY-MM-DD' en hora local. */
export function fechaLocalISO(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Resta días a una fecha 'YYYY-MM-DD' y devuelve 'YYYY-MM-DD'. */
export function restarDias(fechaISO, dias) {
  const [y, m, d] = fechaISO.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  date.setDate(date.getDate() - dias)
  return fechaLocalISO(date)
}

/** Días completos entre dos fechas 'YYYY-MM-DD' (hasta - desde). */
export function diasEntre(desdeISO, hastaISO) {
  const [y1, m1, d1] = desdeISO.split('-').map(Number)
  const [y2, m2, d2] = hastaISO.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}

/**
 * Separa las clases del maestro logueado en propias y suplencias.
 * Una clase es "suplencia" solo si el maestro figura como suplente y NO
 * como titular/maestro_id de esa misma clase.
 *
 * @param {Array<Object>} clases - filas de getMisClases()
 * @param {string} maestroId
 * @param {Map<string,string>|Object} [nombresMaestros] - id → nombre_completo
 * @returns {{ propias: Object[], suplencias: Object[] }}
 *   Cada clase de suplencia sale anotada con `esSuplencia: true` y
 *   `titularNombre`.
 */
export function separarClasesPorRol(clases, maestroId, nombresMaestros = new Map()) {
  const getNombre = (id) => {
    if (!id) return null
    if (nombresMaestros instanceof Map) return nombresMaestros.get(String(id)) || null
    return nombresMaestros[String(id)] || null
  }
  const propias = []
  const suplencias = []
  for (const clase of clases || []) {
    const { esSuplente, esTitular } = resolverPertenenciaClase(clase, maestroId)
    const esMaestroDirecto = clase?.maestro_id && String(clase.maestro_id) === String(maestroId)
    if (esSuplente && !esTitular && !esMaestroDirecto) {
      const titularId = clase.maestro_principal_id || clase.maestro_id || null
      suplencias.push({ ...clase, esSuplencia: true, titularNombre: getNombre(titularId) })
    } else {
      propias.push({ ...clase, esSuplencia: false })
    }
  }
  return { propias, suplencias }
}

/** Primer nombre + primer apellido, para etiquetas cortas. */
export function nombreCorto(nombreCompleto) {
  if (!nombreCompleto) return 'el titular'
  const partes = String(nombreCompleto).trim().split(/\s+/)
  return partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1]}` : partes[0]
}

/**
 * Lista de clases pendientes de registrar, de la más reciente a la más
 * antigua. Excluye hoy (las clases de hoy ya tienen su propia sección) y
 * cualquier fila que no sea 'pendiente' o 'vencida'.
 *
 * @param {Array<Object>} estados - filas de fn_estado_asistencia_maestro
 * @param {string} hoyISO
 * @returns {Array<{clase_id, clase_nombre, fecha, hora_inicio, hora_fin, estado, dias_atraso, sesion_id}>}
 */
export function construirListaPendientes(estados, hoyISO) {
  const vistos = new Set()
  return (estados || [])
    .filter((row) => row && ESTADOS_PENDIENTES.has(row.estado) && row.fecha && row.fecha < hoyISO)
    .filter((row) => {
      // Una clase con dos bloques el mismo día se registra una sola vez.
      const key = `${row.clase_id}|${row.fecha}`
      if (vistos.has(key)) return false
      vistos.add(key)
      return true
    })
    .map((row) => ({
      clase_id: row.clase_id,
      clase_nombre: row.clase_nombre,
      fecha: row.fecha,
      hora_inicio: row.hora_inicio,
      hora_fin: row.hora_fin,
      estado: row.estado,
      sesion_id: row.sesion_id || null,
      dias_atraso: Number.isFinite(row.dias_atraso) ? row.dias_atraso : diasEntre(row.fecha, hoyISO),
    }))
    .sort((a, b) => {
      if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1
      return String(b.hora_inicio || '').localeCompare(String(a.hora_inicio || ''))
    })
}

/** Etiqueta humana del atraso: "Ayer", "Hace 3 días". */
export function etiquetaAtraso(dias) {
  if (dias <= 0) return 'Hoy'
  if (dias === 1) return 'Ayer'
  return `Hace ${dias} días`
}

/**
 * Página `pagina` (0-based) de una lista, para la carga progresiva al hacer
 * scroll (sin botón "Ver todos").
 */
export function pagina(items, numeroPagina, tamano = TAMANO_PAGINA_PENDIENTES) {
  const inicio = numeroPagina * tamano
  return (items || []).slice(inicio, inicio + tamano)
}

/**
 * Suplencias de hoy que le toca cubrir al suplente: ya empezó la hora de
 * clase y nadie la ha registrado.
 *
 * @param {Array<{clase:Object, horario:Object}>} suplenciasHoy
 * @param {Set<string>} registradasHoy - clase_id registradas hoy
 * @param {number} ahoraMin - minutos desde medianoche
 */
export function suplenciasPorCubrir(suplenciasHoy, registradasHoy, ahoraMin) {
  const toMin = (t) => {
    const [h, m] = String(t || '00:00').split(':').map(Number)
    return h * 60 + m
  }
  return (suplenciasHoy || []).filter(
    ({ clase, horario }) => !registradasHoy.has(clase.id) && ahoraMin >= toMin(horario?.hora_inicio),
  )
}
